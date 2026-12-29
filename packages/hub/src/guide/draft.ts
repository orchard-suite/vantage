/**
 * Having a page of a guide written, or put right (VAN-3047): work like any
 * other. A person's press files one item in their program's own work list,
 * in their name, that names the feature and what its page owes, and starts
 * an agent on it. The page is marked with the item, so nobody files it
 * twice and the draft is found from the page.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { HttpError } from '../http.ts';
import { startOnItem } from '../sprout/item-start.ts';
import { withRequired } from '../tracking/labels.ts';
import { kindsFor } from '../tracking/read.ts';
import { rootOf } from '../tracking/kinds.ts';
import { workKindIn } from '../tracking/projects.ts';
import { put } from '../tracking/write.ts';
import type { GuideBook } from './book.ts';
import type { CoveredFeature } from './seen.ts';
import { marksOf, markPage } from './seen.ts';
import { placeLine } from './owed.ts';
import { SHIPPED_KEY } from './shipped.ts';

export interface DraftAsk {
  /** A page of the guide that may be out of date, or `feature:<id>` for one with no page. */
  readonly page: string;
  readonly why?: string | undefined;
  readonly features: readonly CoveredFeature[];
}

export interface Drafted {
  readonly item: string;
  readonly line: string;
}

/** What the marks of a program with no guide are kept under, until it has one. */
export const noGuide = (ws: Pick<AccessibleWorkspace, 'id'>): string => `none:${ws.id}`;

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Files the page's work and starts an agent on it; a page whose draft is asked for already answers that one. */
export async function askDraft(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, book: GuideBook | undefined, ask: DraftAsk): Promise<Drafted> {
  const key = book?.key ?? noGuide(ws);
  const guide = book?.name ?? `the guide of ${ws.name}`;
  const mark = (await marksOf(ctx.db, p.orgId, key)).get(ask.page);
  if (mark?.act === 'draft' && mark.item) return { item: mark.item, line: `${mark.item} has its draft` };
  const kinds = (await kindsFor(ctx, p)).filter((k) => k.workspace_id === ws.id);
  // The list agents build from comes first, then the space's work list, then its tasks.
  const kind = kinds.find((k) => rootOf(k.definition) === 'agentic-work') ?? workKindIn(kinds) ?? kinds.find((k) => rootOf(k.definition) === 'task');
  if (!kind) throw new HttpError(409, `${ws.name} keeps no list of work yet. Add one, then have the page written.`);
  const feature = ask.page.startsWith('feature:') ? ask.features.find((f) => `feature:${f.id}` === ask.page) : undefined;
  const page = book?.pages.get(ask.page);
  if (!feature && !page) throw new HttpError(404, `${guide} has no page ${ask.page}`);
  const name = feature?.title ?? page!.title;
  const where = !book
    ? `${ws.name} has no guide yet. Start it: a document at ${ws.slug}/guide with a \`guide:\` block, this page the first in it (guide#a-guide).`
    : book.address === SHIPPED_KEY ? 'The guide ships in the release: its pages are under `guide/` in the repository, and `guide#a-guide` says how they are written.' : `The guide is ${book.address}. Read it with vantage_outline, and change it with vantage_patch or vantage_write (guide#a-guide).`;
  const place = feature && book ? placeLine(book, feature, ask.features) : undefined;
  const title = feature ? `The guide has a page for ${name}` : `The guide is right again about ${name}`;
  const body = [
    feature ? `${name} has no page in ${guide}, so nobody can read how it works.` : `The page may be out of date. ${ask.why ?? ''}`.trim(),
    '',
    where,
    ...(place ? ['', place] : []),
    '',
    '## Done when',
    '',
    feature ? `- ${cap(guide)} has a page for ${name} that starts with the basics, goes on to every part, option, and limit, and shows a picture of each part.` : `- Every sentence of the page is true of what people have now.`,
    '- Every word was checked on the thing itself, never from memory.',
    '',
  ].join('\n');
  const keys = feature ? [feature.key] : ask.features.filter((f) => page!.features.includes(f.id)).map((f) => f.key);
  const made = await put(ctx, p, { kind: kind.address, title, byHub: true, body, owner: 'me', labels: withRequired(kind.definition, kind.definition.labels.some((l) => l.name === 'feature') && keys.length ? { feature: keys.join(',') } : {}) }, `guide:${key}:${ask.page}:${mark?.at ?? 'first'}`);
  await markPage(ctx.db, p, { key }, ask.page, 'draft', made.key);
  try {
    const s = await startOnItem(ctx, p, made.key, {});
    return { item: made.key, line: s.line };
  } catch (err) {
    // It stays filed: its own page says why no agent is on it.
    if (!(err instanceof HttpError)) throw err;
    return { item: made.key, line: `${made.key} is filed. No agent started: ${err.message}` };
  }
}
