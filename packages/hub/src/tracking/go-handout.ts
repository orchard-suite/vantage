/**
 * The items a run was handed (its `handout`) get a go (VAN-3172 point 2,
 * VAN-3211). When a run takes a `handout` that names items, each item it
 * names that no go holds yet gets one from the person who handed it out,
 * with the `handout`'s words, from that run: the check carries them like
 * any started work, and never wakes the run it handed them to, which
 * builds them. A routine's run gets its gos the same way, as it fires.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { itemTransaction } from './feed.ts';
import { giveGo } from './go-give.ts';
import { fromLabel, GO_OPEN } from './go.ts';
import { runQuery } from './query-read.ts';
import { HUB } from './store.ts';
import type { HandOut } from './handout.ts';

/** The most items one `handout` gives a go, as many as it names. */
export const HANDOUT_GOALS = 50;

/** The keys a `handout` hands: the items it names, then its query's. */
async function keysOf(ctx: AppContext, p: Principal, h: Pick<HandOut, 'items' | 'query'>): Promise<string[]> {
  const keys = [...(h.items ?? [])];
  if (h.query) keys.push(...(await runQuery(ctx, p, h.query, { limit: HANDOUT_GOALS })).rows.map((r) => r.key));
  return [...new Set(keys.map((k) => k.toUpperCase()))].slice(0, HANDOUT_GOALS);
}

/**
 * Gives each item a run's `handout` names its go, from that run, as the
 * person who handed it out. `p` is the run's principal. Answers the keys
 * it gave a go; an item that has an open go already keeps it.
 */
export async function handoutGos(ctx: AppContext, p: Principal, h: Pick<HandOut, 'words' | 'items' | 'query' | 'by'>): Promise<string[]> {
  const keys = await keysOf(ctx, p, h);
  if (!keys.length) return [];
  const free = await ctx.db.query<{ id: string; key: string }>(
    `select g.id, g.key from items g where g.org_id = $1 and g.key = any($2::text[]) and g.class in ('not-started', 'in-progress') and not ${GO_OPEN} order by array_position($2::text[], g.key)`,
    [p.orgId, keys],
  );
  const from = fromLabel(p);
  await itemTransaction(ctx.db, async (tx) => {
    for (const i of free) await giveGo(tx, p.orgId, i.id, { by: h.by, ...(from ? { from } : {}), words: h.words, handed: true }, HUB);
  });
  ctx.log.info('go.handed-out', { run: p.run ?? null, goals: free.map((i) => i.key), elsewhere: keys.filter((k) => !free.some((i) => i.key === k)) });
  return free.map((i) => i.key);
}

/** The open items a run works from its `handout` or its walk-in, by key, in the order they were given. */
export async function runWork(db: Db, orgId: string, run: string): Promise<string[]> {
  const rows = await db.query<{ key: string }>(`select g.key from items g where g.org_id = $1 and g.go ->> 'from' = $2 and ${GO_OPEN} order by g.go ->> 'at', g.key`, [orgId, fromLabel({ run })]);
  return rows.map((r) => r.key);
}
