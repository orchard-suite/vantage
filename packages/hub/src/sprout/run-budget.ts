/**
 * What the runs of one item may spend on the model, as its person set it on
 * the card that started it (ORC-0069 point 3). The hub holds them to it: a
 * turn gets no more than what is left, and one that spends the last of it
 * is cut, and its person is asked whether it goes on. It counts from the
 * item's go, so a new start gives it the same again, and so does its
 * person telling the run itself to go on. Only runs on the shared host
 * count: a person's own machine spends their own sign-in.
 */
import { maybe, type Db } from '../db/db.ts';

/** A run's budget: what its person gave it, and what is left of it. */
export interface RunRoom {
  readonly usd: number;
  readonly left: number;
}

/** The newest turn of an item's runs since its budget began was cut by it; `b` is the budget's row. */
const SPENT = `exists (select 1 from (select t.limit_hit from sprout_turn_rows t join sprout_conversation_rows r on r.id = t.conversation_id
    where t.org_id = b.org_id and t.user_id = r.user_id and r.item_id = b.item_id and r.works = 'start' and t.created_at >= b.since order by t.created_at desc limit 1) last where last.limit_hit = 'budget')`;

/** Sets what the runs of an item may spend, counted from now. */
export async function setRunBudget(tx: Db, orgId: string, itemId: string, usd: number): Promise<void> {
  await tx.query('insert into run_budgets (item_id, org_id, usd) values ($1, $2, $3) on conflict (item_id) do update set usd = excluded.usd, since = now()', [itemId, orgId, usd]);
}

/** What is left for a conversation that builds an item with a budget; undefined for any other. */
export async function runRoom(db: Db, conversationId: string): Promise<RunRoom | undefined> {
  const r = await maybe<{ usd: string; spent: string }>(
    db,
    `select b.usd, coalesce((select sum(t.cost_usd) from sprout_turn_rows t join sprout_conversation_rows r on r.id = t.conversation_id
              where t.org_id = b.org_id and t.user_id = r.user_id and r.item_id = b.item_id and r.works = 'start' and t.created_at >= b.since), 0) as spent
       from sprout_conversation_rows c join run_budgets b on b.item_id = c.item_id where c.id = $1 and c.works = 'start'`,
    [conversationId],
  );
  return r && { usd: Number(r.usd), left: Math.max(0, Number(r.usd) - Number(r.spent)) };
}

/** Of these items, each whose run spent its budget, with what that was. */
export async function budgetsSpent(db: Db, ids: readonly string[]): Promise<ReadonlyMap<string, number>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ item_id: string; usd: string }>(`select b.item_id, b.usd from run_budgets b where b.item_id = any($1::text[]) and ${SPENT}`, [[...ids]]);
  return new Map(rows.map((r) => [r.item_id, Number(r.usd)]));
}

/** Gives an item's runs the same again: its person started it anew. */
export async function renewRunBudget(tx: Db, itemId: string): Promise<void> {
  await tx.query('update run_budgets set since = now() where item_id = $1', [itemId]);
}

/** The same, only where a run spent it; answers whether one had. */
export async function renewIfSpent(tx: Db, itemId: string): Promise<boolean> {
  return (await tx.query(`update run_budgets b set since = now() where b.item_id = $1 and ${SPENT} returning b.item_id`, [itemId])).length > 0;
}
