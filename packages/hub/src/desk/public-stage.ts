/**
 * What the Inbox shows a person of a request they read in public alone
 * (VAN-3155 point 12): the question it asks them, or the move that is
 * theirs. Every word is the public view's or the question's own; what the
 * hub writes for the team (what led here, who is at work, the last note)
 * is never on it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import type { Found } from '../tracking/access.ts';
import type { MoveOption } from '../tracking/gate.ts';
import { publicView, type PublicView } from '../tracking/public-view.ts';
import { asks, cardOf, questionFor, stepsFor, type AskCard } from '../tracking/questions.ts';
import type { Ends, ItemFacts } from './stage.ts';

/** The open question put to the reader, as its card; none when it asks someone else. */
export function publicCard(p: Pick<Principal, 'userId' | 'teamIds'>, f: Pick<Found, 'item'>, key: string): AskCard | undefined {
  const mine = f.item.questions.filter((q) => asks(q, p));
  const q = questionFor({ questions: mine }, p);
  if (!q) return undefined;
  // What the hub writes for the team stays with the team; an approver's question is written for them, whole.
  const { before, silent, start: _start, detail: _detail, first: _first, ...said } = cardOf(q);
  const steps = q.step ? stepsFor({ questions: mine }, p) : [];
  return { ...said, id: q.id, ...(steps.length ? { steps } : {}), api: `/api/v1/items/${encodeURIComponent(key)}/answer`, ...(q.approval ? { ...(before ? { before } : {}), ...(silent ? { silent } : {}) } : { pictures: true as const }) };
}

const factsOf = (v: PublicView, href: string): ItemFacts => ({ key: v.key, title: v.title, state: v.stateText, href, owner: v.owner, holders: v.holders, excerpt: v.body.split(/\n\s*\n/)[0]?.trim() ?? '', done: [], history: null });

export interface PublicAsk {
  readonly item: ItemFacts;
  readonly card?: AskCard;
  readonly moves: readonly MoveOption[];
  readonly ends: Ends;
}

/** One request on the Inbox, as its public view says it. */
export async function publicAsk(ctx: AppContext, p: Principal, f: Found, href: string): Promise<PublicAsk> {
  const v = await publicView(ctx, p, f);
  const card = publicCard(p, f, v.key);
  if (!card && !v.moves.length) throw new HttpError(409, `${v.key} no longer waits on you`);
  return { item: factsOf(v, href), ...(card ? { card } : {}), moves: v.moves, ends: { end: { where: 'person', line: `The people who work ${v.key} read what you say.` }, closed: [] } };
}
