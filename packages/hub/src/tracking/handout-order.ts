/**
 * A hand-out's items are an order's goals (VAN-3172 point 2). When a run
 * takes a hand-out that names items, the hub writes an order for it: its
 * goals are the items, in the order given, so the run can be steered like
 * any order. The hand-out keeps its words and who gave it; the order is
 * where the list lives. Items that are already goals of an open order of
 * the same person bind the run to that order instead, so no item is the
 * goal of two. A routine's run gets its order the same way, as it fires.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { findItem } from './access.ts';
import { OPEN_ORDER } from './order-measures.ts';
import { fileOrder } from './order-file.ts';
import { runQuery } from './query-read.ts';
import { link } from './write.ts';
import type { HandOut } from './handout.ts';

/** The most goals a hand-out's order takes, as many as a hand-out names. */
export const HANDOUT_GOALS = 50;
/** The longest title an order takes from a hand-out's words. */
const TITLE = 120;

/** A hand-out's words as an order's title: its name, else its first line, cut at a word. */
function titleOf(h: Pick<HandOut, 'name' | 'words'>): string {
  const line = (h.name ?? h.words).split('\n')[0]!.trim();
  if (line.length <= TITLE) return line;
  const cut = line.slice(0, TITLE);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 40)).trimEnd()}…`;
}

/** The keys a hand-out hands: the items it names, then its query's. */
async function keysOf(ctx: AppContext, p: Principal, h: Pick<HandOut, 'items' | 'query'>): Promise<string[]> {
  const keys = [...(h.items ?? [])];
  if (h.query) keys.push(...(await runQuery(ctx, p, h.query, { limit: HANDOUT_GOALS })).rows.map((r) => r.key));
  return [...new Set(keys.map((k) => k.toUpperCase()))].slice(0, HANDOUT_GOALS);
}

/** Each key's open order, of any person, that already holds it as a goal. */
async function inOrders(db: Db, orgId: string, keys: readonly string[]): Promise<Map<string, { key: string; owner: string | null }>> {
  const rows = await db.query<{ goal: string; key: string; owner: string | null }>(
    `select t.key as goal, o.key, case when o.owner_kind = 'user' then o.owner_id end as owner
       from items t join item_links l on l.target = t.id and l.rel = 'waits-on' join items o on o.id = l.item_id join item_kinds k on k.id = o.kind_id
      where t.org_id = $1 and t.key = any($2::text[]) and ${OPEN_ORDER}
      order by o.created_at`,
    [orgId, keys],
  );
  const out = new Map<string, { key: string; owner: string | null }>();
  for (const r of rows) if (!out.has(r.goal)) out.set(r.goal, { key: r.key, owner: r.owner });
  return out;
}

/**
 * Writes the order a run's hand-out runs as, or binds the run to the open
 * order of its person that already holds its first item. `p` is the run's
 * principal, so the order is stamped as written from that run. Answers the
 * order's key; none when the hand-out names no item. Sent twice with one
 * key, it lands once.
 */
export async function orderHandout(ctx: AppContext, p: Principal, h: Pick<HandOut, 'name' | 'words' | 'items' | 'query'>, key: string): Promise<string | undefined> {
  const keys = await keysOf(ctx, p, h);
  if (!keys.length) return undefined;
  const held = await inOrders(ctx.db, p.orgId, keys);
  const bound = held.get(keys[0]!);
  if (bound && bound.owner === p.userId) return bound.key;
  const first = await findItem(ctx, p, keys[0]!);
  const scope = first.item.scope ?? (await maybe<{ scope: string | null }>(ctx.db, 'select scope from workspaces where id = $1', [first.item.workspaceId]))?.scope ?? null;
  const order = await fileOrder(ctx, p, first.item.workspaceId, { title: titleOf(h), scope, body: h.words }, `${key}:order`);
  for (const k of keys) {
    if (held.has(k)) continue;
    await link(ctx, p, order, { rel: 'waits-on', target: k }, `${key}:goal:${k}`);
  }
  ctx.log.info('order.handed-out', { order, run: p.run ?? null, goals: keys.filter((k) => !held.has(k)).length, elsewhere: keys.filter((k) => held.has(k)) });
  return order;
}

/** Keeps the order on the run's hand-out, once it is written. */
export async function keepOrder(db: Db, orgId: string, run: string, order: string): Promise<void> {
  await db.query(`update runs set handout = handout || jsonb_build_object('order', $3::text) where org_id = $1 and id = $2 and handout is not null`, [orgId, run, order]);
}
