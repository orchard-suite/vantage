/**
 * The run a check's own conversation belongs to. A check is asked in a
 * conversation of its author's that no list shows: it names its run where
 * a job's names its job, so nothing it says is counted as a person's use,
 * and it may hold nothing for a person to send.
 */
import { maybe, type Db } from '../../db/db.ts';
import { trialsOn, type Trial } from './trials.ts';

const CHECK = 'check:';
export const checkRunName = (id: string): string => `${CHECK}${id}`;

/** The check run a conversation is for, with the trial whose new version answers it; undefined for a job's. */
export async function checkOf(db: Db, orgId: string, run: string): Promise<{ readonly id: string; readonly trials: readonly Trial[] } | undefined> {
  if (!run.startsWith(CHECK)) return undefined;
  const id = run.slice(CHECK.length);
  const r = await maybe<{ trial: string }>(db, 'select trial from sprout_check_runs where org_id = $1 and id = $2', [orgId, id]);
  return { id, trials: r?.trial ? (await trialsOn(db, orgId)).filter((t) => t.id === r.trial) : [] };
}
