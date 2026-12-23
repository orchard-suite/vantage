/**
 * What a finished item frees (VAN-0007): the open items that waited on it
 * and wait on nothing open now. A move that closes an item names them in
 * its answer, so the agent that finished the work sees what it opened. An
 * item set aside frees nothing (VAN-3156): what waited on it lost what it
 * was written for, and the answer says so.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { WAITS } from './facts.ts';
import { find } from './read.ts';
import type { WriteAnswer } from './write.ts';

/** The open items that waited on this one and wait on nothing open now, as the reader may see them. */
export async function freedBy(ctx: AppContext, p: Principal, itemId: string): Promise<string[]> {
  const keys = (await ctx.db.query<{ key: string }>(`select i.key from items i where i.class not in ('done', 'parked') and exists (select 1 from item_links l0 where l0.item_id = i.id and l0.rel = 'waits-on' and l0.target = $1) and not ${WAITS} order by i.key`, [itemId])).map((r) => r.key);
  if (!keys.length) return [];
  return (await find(ctx, p, { keys, limit: keys.length })).rows.map((r) => r.key).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** A move's answer, with the items it just freed when it closed the item. */
export async function withFreed(ctx: AppContext, p: Principal, itemId: string, a: WriteAnswer): Promise<WriteAnswer> {
  if (a.status !== 'done') return a;
  const [closed] = await ctx.db.query<{ class: string }>("select class from items where id = $1 and class in ('done', 'parked')", [itemId]);
  if (!closed) return a;
  const freed = await freedBy(ctx, p, itemId);
  if (!freed.length) return a;
  return { ...a, line: closed.class === 'parked' ? `${a.line}; ${freed.join(', ')} waited on it and cannot be built as written: shape ${freed.length === 1 ? 'it' : 'each'} again, or set it aside` : `${a.line}; frees ${freed.join(', ')}, free to start now, and the hub hands ${freed.length === 1 ? 'its builder' : 'each one\'s builder'} this item's last handoff` };
}
