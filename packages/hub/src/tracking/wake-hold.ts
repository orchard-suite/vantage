/**
 * How long a wake holds its item for the session that waited (ORC-1021,
 * ORC-1027): until its end, and past it while the waiting run still beats
 * or its machine's listener sleeps, never longer than WAKE_HOLD_DAYS.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { LOST_SECONDS, WAKE_HOLD_DAYS, WAKE_HOLD_MINUTES } from './wake-shape.ts';

/**
 * Whether a wake's hold still holds: before its end, or, for no longer
 * than WAKE_HOLD_DAYS after the wake, while the waiting run still beats,
 * or while its machine's listener sleeps or woke less than a hold ago.
 * `org`, `run`, and `until` are SQL for the organization, the waiting
 * run, and the hold's end.
 */
export function wakeHoldSql(org: string, run: string, until: string): string {
  const wokeAt = `(${until} - make_interval(mins => ${WAKE_HOLD_MINUTES}))`;
  const beats = `(wr.ended is null and wr.beats and greatest(wr.seen_at, wr.last_at) > now() - make_interval(secs => ${LOST_SECONDS}))`;
  const listens = `exists (select 1 from listeners li where li.org_id = wr.org_id and li.user_id = wr.user_id and li.machine = wr.seat ->> 'machine'
      and (li.seen_at < now() - make_interval(secs => ${LOST_SECONDS}) or greatest(li.awake_since, ${wokeAt}) > now() - make_interval(mins => ${WAKE_HOLD_MINUTES})))`;
  return `(${until} > now() or (${wokeAt} > now() - make_interval(days => ${WAKE_HOLD_DAYS}) and exists (select 1 from runs wr where wr.org_id = ${org} and wr.id = ${run} and (${beats} or ${listens}))))`;
}

/** The item (aliased `i`) is held for the session a wake named. */
export const WAKE_HELD = `(i.resume_woke and ${wakeHoldSql('i.org_id', 'i.resume_run', 'i.resume_until')})`;

/** Whether the wake on this item still holds it for the session that waited. */
export async function wakeHolds(db: Db, orgId: string, run: string, until: string): Promise<boolean> {
  return !!(await maybe<{ holds: boolean }>(db, `select ${wakeHoldSql('$1', '$2', '$3::timestamptz')} as holds`, [orgId, run, until]))?.holds;
}
