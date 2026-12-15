/**
 * The queue's order under steering (VAN-3086): the rows an agent may take,
 * in their owners' order, put in the order the steering scopes above them set. With
 * no scope steering, the queue keeps its own order.
 */
import type { Db } from '../db/db.ts';
import { lineupPlaces, rollUp, scopeFacts } from './load.ts';
import { steer, type Candidate, type ProgramLoad } from './order.ts';
import { limitsOf, seatKey, seatsOf, steeringOf, treeOf } from './rules.ts';

/** A row the queue may offer, as steering reads it. */
export interface QueueRow {
  readonly id: string;
  /** Its scope, else its workspace's. */
  readonly scope: string | null;
  readonly class: string;
  /** When work on it began; a not-started item with one went back when nobody held it, and is still started work (VAN-3136). */
  readonly began: Date | null;
  readonly resume: boolean;
}

/** The rows in steered order, at most `limit`, and how many a cap holds back; undefined when no scope steers. */
export async function steered<T extends QueueRow>(db: Db, orgId: string, rows: readonly T[], limit: number): Promise<{ picked: readonly T[]; held: number } | undefined> {
  const steering = await steeringOf(db, orgId);
  if (!steering.size) return undefined;
  const tree = await treeOf(db, orgId);
  const places = new Map(await Promise.all([...steering.values()].map(async (s) => [s.scope, await lineupPlaces(db, s.lineup)] as const)));
  const cands = rows.map((r) => {
    const seats = seatsOf(r.scope, tree, steering);
    const pos = seats[0] ? places.get(seats[0].dept)?.get(r.id)?.pos : undefined;
    return { row: r, id: r.id, started: r.class === 'in-progress' || (r.class === 'not-started' && r.began !== null), resume: r.resume, seats, ...(pos !== undefined ? { lineup: pos } : {}) } satisfies Candidate & { row: T };
  });
  const facts = await scopeFacts(db, orgId);
  const programs = new Map<string, ProgramLoad>();
  for (const s of cands.flatMap((c) => c.seats)) {
    const k = seatKey(s);
    if (programs.has(k) || s.program === undefined) continue;
    const f = rollUp(facts, tree.parents, s.program);
    const l = limitsOf(steering.get(s.dept)!.rules, s.program);
    programs.set(k, { ...(l.cap !== undefined ? { cap: l.cap } : {}), ...(l.floor !== undefined ? { floor: l.floor } : {}), load: f.load, served: f.served });
  }
  const r = steer(cands, programs, limit);
  return { picked: r.picked.map((c) => c.row), held: r.held };
}
