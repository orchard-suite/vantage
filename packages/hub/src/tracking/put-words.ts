/** The words of a put as the hub keeps them: an agent's title and the text above the section for the agent are each read before they are saved, and said again in plain words when they stay unclear (VAN-3150, VAN-0014 point 5). */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { plainBody, withSwaps, type PlainBody } from '../writing/body-door.ts';
import { keepTitles, type KeptTitles } from '../writing/title.ts';
import { shapeOfKind } from '../writing/title-judge.ts';
import type { Found } from './access.ts';
import { editBody } from './body.ts';
import { rootOf, type KindRow } from './kinds.ts';
import { bodyOf } from './read.ts';
import { TITLE_MAX, WRITTEN_TITLE_RULE } from './state.ts';
import type { PutInput } from './write.ts';

/** What the hub did with the words of a put, for its answer and for what it keeps of them. */
export interface Heard {
  said: string;
  made: boolean;
  /** The title the judge read and passed. */
  read?: string | undefined;
  /** The text the hub said again, as the agent wrote it. */
  was: Readonly<Record<string, string>>;
}

/** What both reads answer, or every refusal at once, so an agent mends its words in one try. */
export async function bothRead<A, B>(a: Promise<A>, b: Promise<B>): Promise<[A, B]> {
  const [x, y] = await Promise.allSettled([a, b]);
  const no = [x, y].flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
  if (no.length === 2 && no.every((e) => e instanceof HttpError && e.status === 400)) throw badRequest(no.map((e) => (e as Error).message).join('. And '));
  if (no.length) throw no[0];
  return [(x as PromiseFulfilledResult<A>).value, (y as PromiseFulfilledResult<B>).value];
}

/** The texts of several new items of one write, read side by side. */
export const plainBodies = (ctx: AppContext, p: Principal, items: readonly { readonly title: string; readonly body?: string | undefined }[]): Promise<PlainBody[]> =>
  items.map((x, i) => plainBody(ctx, p, x.body ?? '', { title: x.title, place: `write:${i}` })).reduce((before, one) => bothRead(before, one).then(([all, x]) => [...all, x]), Promise.resolve<PlainBody[]>([]));

/** A put with its title and its text as the hub keeps them. */
export async function keepWords(ctx: AppContext, p: Principal, input: PutInput, kind: KindRow, found: Found | undefined, heard: Heard): Promise<PutInput> {
  const theirs = !input.copied && !input.byHub;
  const fresh = theirs && !!input.title?.trim() && input.title !== found?.item.title && rootOf(kind.definition) !== 'plan';
  const text = theirs && !kind.definition.owner && (input.body !== undefined || !!input.edits);
  const before = found && (fresh || text) ? ((await bodyOf(ctx, found.item)) ?? '') : '';
  const next = input.edits && found ? editBody(found.item.key, before, input.edits) : (input.body ?? '');
  const on = found ? `${found.item.key} (${input.title ?? found.item.title})` : input.title;
  const [titled, body] = await bothRead<KeptTitles | undefined, PlainBody | undefined>(
    fresh ? keepTitles(ctx, p, [input.title], shapeOfKind(kind.definition), text ? next : before) : Promise.resolve(undefined),
    text ? plainBody(ctx, p, next, { before, title: on, itemId: found?.item.id }) : Promise.resolve(undefined),
  );
  let out = input;
  if (titled) {
    Object.assign(heard, { said: titled.said, read: titled.read ? titled.titles[0] : undefined });
    out = { ...out, title: titled.titles[0] };
  }
  if (body) {
    heard.said += body.said;
    heard.was = body.was;
    if (body.swaps.length) out = input.edits ? { ...out, edits: [...input.edits, ...body.swaps] } : { ...out, body: withSwaps(next, body.swaps) };
  }
  // A long title is saved, and the answer says it runs long: only one past what is stored is refused (VAN-3150).
  if (out.title !== undefined && (!out.title.trim() || out.title.length > TITLE_MAX)) {
    const rule = out.copied ? `a title is 1 to ${TITLE_MAX} characters` : WRITTEN_TITLE_RULE;
    throw badRequest(out.title.trim() ? tooLong('title', out.title.length, rule) : rule);
  }
  return out;
}
