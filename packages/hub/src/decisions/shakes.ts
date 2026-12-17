/**
 * What a change to a record moves under approved work (VAN-3111): its own
 * substance, its acceptance on a seam of the spine, and the substance of a
 * record it supersedes. These are the parts of a record `decision_substance`
 * hashes; a write marked minor moves none of them.
 */
import type { Db } from '../db/db.ts';
import type { Ground } from '../tracking/shaken.ts';
import { placedByIds, refOf, type DecisionFields, type PlacedRow } from './repo.ts';

const SUBSTANCE = ['title', 'status', 'decision', 'consequences', 'position', 'superseded_by_id'] as const;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The grounds of a change from `row` to `next`, with each record it supersedes on the way. */
export function recordGrounds(row: PlacedRow, next: DecisionFields, superseded: readonly PlacedRow[]): Ground[] {
  const changes = SUBSTANCE.some((k) => !same(row[k], next[k]));
  const accepts = next.status === 'accepted' && row.status !== 'accepted';
  return [
    ...(changes || accepts ? [{ kind: 'record' as const, id: row.id, ref: refOf(row), changes, accepts, planned: row.status === 'accepted' }] : []),
    ...superseded.map((o) => ({ kind: 'record' as const, id: o.id, ref: refOf(o), changes: true, accepts: false, planned: true })),
  ];
}

/** How the change reads in a note on an item it shook. */
export function changeText(row: PlacedRow, next: DecisionFields, message: string | undefined): string {
  if (next.status === 'accepted' && row.status !== 'accepted') return `${refOf(row)} was accepted`;
  return `${refOf(row)} changed${message ? `: ${message}` : ''}`;
}

/** The grounds of a new record accepted as it is written: each accepted record it amends, whose open work, approved or planned, rests on what it changes (VAN-0025). */
export async function amendedGrounds(db: Db, orgId: string, amends: readonly string[]): Promise<Ground[]> {
  if (!amends.length) return [];
  return (await placedByIds(db, orgId, amends)).filter((r) => r.status === 'accepted').map((r) => ({ kind: 'record' as const, id: r.id, ref: refOf(r), changes: true, accepts: false, planned: true }));
}
