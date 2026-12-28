/**
 * The one question card a thing holds for its reader, when it waits on
 * them: a proposed record's ask they may rule (VAN-0024), or an item's
 * open question put to them. The item page and Sprout's chat draw the
 * same card from here (VAN-3142 point 4), so a person answers a thing the
 * same way wherever it reaches them.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { askCard } from '../decisions/ask.ts';
import { present, requireDecision } from '../decisions/read.ts';
import { mayRule, waits } from '../decisions/rule.ts';
import { questionOf } from '../desk/stage.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { asks, type AskCard } from '../tracking/questions.ts';

/** A record's ask, when it is proposed and the reader may rule it. */
export async function recordCard(ctx: AppContext, p: Principal, ref: string): Promise<AskCard | undefined> {
  const found = await requireDecision(ctx, p, ref, 'viewer').catch(() => undefined);
  if (!found || !waits(found.row) || !(await mayRule(ctx.dbRead, p, found.row))) return undefined;
  const [d] = await present(ctx, p, [found.row]);
  return d?.ask && d.status === 'proposed' ? askCard({ ref: d.ref, ask: d.ask }) : undefined;
}

/** An item's open question as its card; `put` keeps only a question put to the reader. */
export async function itemCard(ctx: AppContext, p: Principal, key: string, put = false): Promise<AskCard | undefined> {
  const part = await findItem(ctx, p, key).catch(() => undefined);
  const open = part?.item.questions.length ? part : undefined;
  if (!open || (put && !open.item.questions.some((q) => asks(q, p)))) return undefined;
  return cardOn(ctx, p, open, key);
}

/** The card of an item already read, for the open questions it is handed with. */
export async function cardOn(ctx: AppContext, p: Principal, f: Found, key: string): Promise<AskCard> {
  const q = await questionOf(ctx, p, f);
  return { ...q.card, id: q.card.id || null, api: `/api/v1/items/${encodeURIComponent(key)}/answer` };
}

/** The card a thing named by `key` holds for its reader, when it waits on them. */
export function waitingCard(ctx: AppContext, p: Principal, key: string, kind: 'item' | 'record'): Promise<AskCard | undefined> {
  return kind === 'record' ? recordCard(ctx, p, key) : itemCard(ctx, p, key, true);
}
