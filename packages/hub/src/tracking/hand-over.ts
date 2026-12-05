/**
 * What one person answers for, handed to another (VAN-3024): a pending
 * person the scope tree made, when a person who already signed in turns
 * out to hold one of their addresses. Each open item the first owns or
 * holds moves by the hub's own events through the store, so its history
 * says who had it before.
 */
import type { Db } from '../db/db.ts';
import { append, HUB, stateById } from './store.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import type { EventData } from './state.ts';
import { lockItems } from './feed.ts';

/** Moves each open item `from` owns or holds to `to`; answers how many items moved. Call inside a transaction. */
export async function handOver(tx: Db, orgId: string, from: string, to: string): Promise<number> {
  const rows = await tx.query<{ id: string; kind_id: string }>(
    "select id, kind_id from items where org_id = $1 and class not in ('done', 'parked') and ((owner_kind = 'user' and owner_id = $2) or holders ? $2) order by key",
    [orgId, from],
  );
  await lockItems(tx, rows.map((r) => r.id));
  const kinds = new Map<string, Awaited<ReturnType<typeof kindById>>>();
  for (const r of rows) {
    if (!kinds.has(r.kind_id)) kinds.set(r.kind_id, await kindById(tx, r.kind_id));
    const kind = kinds.get(r.kind_id);
    if (!kind) continue;
    const members = await membersOf(tx, orgId, kind.definition);
    let s = await stateById(tx, r.id, true);
    if (!s) continue;
    const events: EventData[] = [];
    if (s.owner?.kind === 'user' && s.owner.id === from) events.push({ type: 'assigned', owner: { kind: 'user', id: to } });
    if (s.holders.includes(from)) events.push({ type: 'released', userId: from }, ...(s.holders.includes(to) ? [] : [{ type: 'held' as const, userId: to }]));
    for (const data of events) s = await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} handed to the person who holds its owner's address`, named: (x) => namedBy(kind.definition, x, members) });
  }
  return rows.length;
}
