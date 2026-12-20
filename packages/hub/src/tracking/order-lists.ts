/**
 * What a person said of one item of an order (VAN-3211): the items they
 * started past what each waits on (`past`), and the items they paused
 * (`paused`). Each is a label on the order, its keys in one line, written
 * as the person who pressed, so the order's history says who and when.
 * The check reads them: an item started past its wait starts while it
 * waits, and a paused item never starts until its person starts it again.
 */
import type { Db } from '../db/db.ts';
import { stateById, append, type Actor } from './store.ts';
import { kindById } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import type { ItemState } from './state.ts';

export type OrderList = 'past' | 'paused';

/** The keys an order's list holds. */
export function listOf(labels: ItemState['labels'], list: OrderList): ReadonlySet<string> {
  const v = labels[list];
  return new Set(typeof v === 'string' ? v.split(',').map((k) => k.trim()).filter(Boolean) : []);
}

/** Adds keys to an order's list, or takes them out, as the actor, in the transaction given; nothing when the list already says so. */
export async function setList(tx: Db, orgId: string, orderId: string, list: OrderList, change: { readonly add?: readonly string[]; readonly drop?: readonly string[] }, actor: Actor): Promise<void> {
  const s = await stateById(tx, orderId, true);
  const kind = s && (await kindById(tx, s.kindId));
  if (!s || !kind) return;
  const keys = new Set(listOf(s.labels, list));
  for (const k of change.add ?? []) keys.add(k);
  for (const k of change.drop ?? []) keys.delete(k);
  const next = [...keys].sort().join(',');
  if (next === [...listOf(s.labels, list)].sort().join(',')) return;
  const members = await membersOf(tx, orgId, kind.definition);
  await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'changed', labels: { [list]: next || null } }, actor, key: undefined, answer: `${s.key}: ${list} ${next || 'none'}`, named: (x) => namedBy(kind.definition, x, members) });
}
