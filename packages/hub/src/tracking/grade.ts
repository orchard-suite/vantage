/**
 * How sure a done item is (VAN-3079). Every done item carries one grade,
 * set by the move that made it done and kept by the fold:
 *
 * - proven: the hub moved it on evidence a machine read;
 * - approved: a person made it done through an approval move, so a second
 *   person checked it;
 * - attested: a person or an agent made it done on their own word, or a
 *   tracker closed its ticket.
 *
 * Nobody picks a grade: the kind's lifecycle says who may make each move
 * into done, and the move names its grade.
 */
import type { LifecycleMove } from '@vantage/model';

export const GRADES = ['proven', 'approved', 'attested'] as const;
export type Grade = (typeof GRADES)[number];

/** Whether a word names a grade. */
export const isGrade = (v: string): v is Grade => (GRADES as readonly string[]).includes(v);

/** The grade a move into done gives the item: proof's move is proven, an approval approved, any other move attested. */
export function gradeOfMove(move: Pick<LifecycleMove, 'who' | 'approval'>): Grade {
  if ((move.who ?? []).includes('proof')) return 'proven';
  return move.approval ? 'approved' : 'attested';
}

/** The weakest of several grades: a parent is only as sure as its least sure part. Proven when there are none. */
export function weakest(grades: Iterable<Grade | null | undefined>): Grade {
  let rank = 0;
  for (const g of grades) rank = Math.max(rank, g ? GRADES.indexOf(g) : 0);
  return GRADES[rank]!;
}

/** A grade as a person reads it. */
export const GRADE_TEXT: Readonly<Record<Grade, string>> = { proven: 'proven', approved: 'approved', attested: 'attested' };
