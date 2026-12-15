/**
 * The day's cards from agents, for the daily cold reader (VAN-0014 point
 * 5). The eval run reads each open question an agent or a job asked that no
 * run has read yet, as the card its reader sees, judges it on its own
 * machine, and sends the verdict back. A card that fails is a miss against
 * whoever wrote it. A card is read once. One answered before a run reads it
 * is never judged: its reader could act on it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { requirePlatform } from '../roles.ts';
import { findItem } from '../tracking/access.ts';
import { recordMiss } from '../tracking/card-misses.ts';
import { stateOf } from '../tracking/kinds.ts';
import { cardOn, cardText } from './explain.ts';

/** How far back a run looks, so a day with no run loses no card. */
const BACK_DAYS = 7;
/** The most cards one run reads. */
export const CARDS_MAX = 40;
const WHY_MAX = 600;

export interface DayCard {
  readonly item: string;
  readonly card: string;
  /** The card as plain facts: every line its reader sees. */
  readonly text: string;
}

/** The open cards agents wrote that no run has read, oldest first, as the caller would read them. */
export async function dayCards(ctx: AppContext, p: Principal): Promise<DayCard[]> {
  requirePlatform(p);
  const rows = await ctx.dbRead.query<{ key: string; card: string }>(
    `select i.key, q ->> 'id' as card
       from items i, jsonb_array_elements(i.questions) q
      where i.org_id = $1 and q ->> 'agent' is not null and (q ->> 'at')::timestamptz > now() - make_interval(days => $2)
        and not exists (select 1 from card_reads r where r.item_id = i.id and r.card = q ->> 'id')
      order by q ->> 'at' limit $3`,
    [p.orgId, BACK_DAYS, CARDS_MAX],
  );
  const out: DayCard[] = [];
  for (const row of rows) {
    const f = await findItem(ctx, p, row.key).catch(() => undefined);
    const on = f ? await cardOn(ctx, p, f, row.card) : undefined;
    if (f && on) out.push({ item: f.item.key, card: row.card, text: cardText(f.item, stateOf(f.kind.definition, f.item.state)?.text ?? f.item.state, on.card) });
  }
  return out;
}

/** Keeps the cold reader's verdict on one card. A card read before keeps its first verdict. A fail is a miss against the card's writer. */
export async function keepRead(ctx: AppContext, p: Principal, ref: string, read: { readonly card: string; readonly pass: boolean; readonly why: string }): Promise<void> {
  requirePlatform(p);
  const f = await findItem(ctx, p, ref);
  const on = await cardOn(ctx, p, f, read.card);
  if (!on) throw new HttpError(409, `${f.item.key} no longer shows this card.`);
  const kept = await ctx.db.query<{ id: string }>('insert into card_reads (id, org_id, item_id, card, pass, why) values ($1, $2, $3, $4, $5, $6) on conflict (item_id, card) do nothing returning id', [`read_${randomId()}`, p.orgId, f.item.id, read.card, read.pass, read.why.slice(0, WHY_MAX)]);
  if (kept.length && !read.pass) await recordMiss(ctx.db, ctx.log, { orgId: p.orgId, miss: 'cold-read', writer: on.writer, itemId: f.item.id, card: read.card });
}
