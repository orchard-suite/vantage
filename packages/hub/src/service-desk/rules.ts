/**
 * How a service desk works (VAN-3223): the answers its tickets follow
 * where nobody chose another. Every length of time a ticket's next step is
 * worked out from stands here, in working time, and a ticket of a high
 * priority takes the shorter one.
 */
import type { Db } from '../db/db.ts';
import { HOUR_MS, workCalendar, type WorkCalendar } from '../time/working.ts';

/** A length of working time, and the one a ticket of a high priority takes. */
export interface Span {
  readonly usual: number;
  readonly high: number;
}

export interface DeskRules {
  /** How long the desk takes to answer, when its lane promises no time and each time the customer writes back. */
  readonly reply: Span;
  /** How long after the desk's own word the customer hears from it again, when nobody said when. */
  readonly word: Span;
  /** The same while the ticket waits on work someone else does. */
  readonly underWay: Span;
  /** How long the desk waits for a customer before it asks again. */
  readonly chase: Span;
  /** How many times the desk asks again in writing before it calls. */
  readonly tries: number;
}

/** The usual answers, for a working day of this many hours. */
export const usualRules = (dayHours: number): DeskRules => {
  const day = dayHours * HOUR_MS;
  return { reply: { usual: day, high: 2 * HOUR_MS }, word: { usual: day, high: 4 * HOUR_MS }, underWay: { usual: 5 * day, high: 5 * day }, chase: { usual: 2 * day, high: 4 * HOUR_MS }, tries: 2 };
};

/** A priority worth saying, and worth the shorter time: the top of its kind's list. */
export const isHigh = (priority: unknown): boolean => typeof priority === 'string' && /^(highest|high|urgent|critical)$/i.test(priority);

export const spanOf = (s: Span, high: boolean): number => (high ? s.high : s.usual);

/** When a desk that starts to wait for a customer now asks them again. */
export async function chaseAt(db: Db, orgId: string, priority: unknown, now: number): Promise<number> {
  const cal: WorkCalendar = await workCalendar(db, orgId);
  return cal.after(now, spanOf(usualRules(cal.dayHours).chase, isHigh(priority))) ?? now + 86_400_000;
}
