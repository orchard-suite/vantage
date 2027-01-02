/**
 * The one question card a thing holds for its reader, when it waits on
 * them: a proposed record's ask they may rule (VAN-0024), or an item's
 * open question put to them. The item page and Sprout's chat draw the
 * same card from here (VAN-3142 point 4), so a person answers a thing the
 * same way wherever it reaches them.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { askCard } from '../decisions/ask.ts';
import { present, requireDecision } from '../decisions/read.ts';
import { mayRule, waits } from '../decisions/rule.ts';
import { publicCard } from '../desk/public-stage.ts';
import { askCardOf, questionOf, questionsOf } from '../desk/stage.ts';
import type { FloorRun } from '../floor/read.ts';
import { findReadable, type Found } from '../tracking/access.ts';
import { asks, type AskCard } from '../tracking/questions.ts';

/** A record's ask, when it is proposed and the reader may rule it. */
export async function recordCard(ctx: AppContext, p: Principal, ref: string): Promise<AskCard | undefined> {
  const found = await requireDecision(ctx, p, ref, 'viewer').catch(() => undefined);
  if (!found || !waits(found.row) || !(await mayRule(ctx.dbRead, p, found.row))) return undefined;
  const [d] = await present(ctx, p, [found.row]);
  return d?.ask && d.status === 'proposed' ? askCard({ ref: d.ref, ask: d.ask, askFirst: d.askFirst }) : undefined;
}

/** An item's open question as its card; `put` keeps only a question put to the reader. */
export async function itemCard(ctx: AppContext, p: Principal, key: string, put = false): Promise<AskCard | undefined> {
  const part = await findReadable(ctx, p, key).catch(() => undefined);
  const open = part?.item.questions.length ? part : undefined;
  if (!open || (put && !open.item.questions.some((q) => asks(q, p)))) return undefined;
  return open.publicly ? publicCard(p, open, key) : cardOn(ctx, p, open, key);
}

/** The card of an item already read, for the open questions it is handed with. */
export async function cardOn(ctx: AppContext, p: Principal, f: Found, key: string): Promise<AskCard> {
  const own = f.publicly ? publicCard(p, f, key) : undefined;
  if (own) return own;
  if (f.publicly) throw new HttpError(409, `${key} asks you nothing now`);
  const q = await questionOf(ctx, p, f);
  return { ...q.card, id: q.card.id || null, api: `/api/v1/items/${encodeURIComponent(key)}/answer` };
}

/** Each question an agent's run waits on that its reader answers, a card each, whole. */
export async function runCards(ctx: AppContext, p: Principal, r: FloorRun): Promise<AskCard[]> {
  if (!r.asks) return [];
  const on = await ctx.dbRead.query<{ key: string }>("select key from items where org_id = $1 and questions @> $2::jsonb and class not in ('done', 'parked') order by key", [p.orgId, JSON.stringify([{ run: r.id }])]);
  const cards = async (key: string, own: boolean): Promise<AskCard[]> => {
    const f = await findReadable(ctx, p, key).catch(() => undefined);
    const questions = f?.item.questions.filter((q) => asks(q, p) && (!own || q.run === r.id)) ?? [];
    if (!f || !questions.length) return [];
    if (f.publicly) return [publicCard(p, { ...f, item: { ...f.item, questions } }, key)].flatMap((c) => c ?? []);
    return Promise.all((await questionsOf(ctx, p, { ...f, item: { ...f.item, questions } })).map((c) => askCardOf(ctx, f, key, c)));
  };
  const own = (await Promise.all(on.map((i) => cards(i.key, true)))).flat();
  // An item it holds may wait on a question another session asked.
  return own.length || !r.item ? own : cards(r.item.key, false);
}

/** The card a thing named by `key` holds for its reader, when it waits on them. */
export function waitingCard(ctx: AppContext, p: Principal, key: string, kind: 'item' | 'record'): Promise<AskCard | undefined> {
  return kind === 'record' ? recordCard(ctx, p, key) : itemCard(ctx, p, key, true);
}
