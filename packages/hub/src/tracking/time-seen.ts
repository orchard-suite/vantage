/**
 * Some events are about one person, and only some readers see them. A
 * person's hours (VAN-3094, VAN-3095): an item's history, the change
 * feed, a run's events, and a program's changes show a time event only to
 * whoever may read numbers about its person: the person, their manager,
 * Platform admins, org readers, and holders of an analytics grant on the
 * item's workspace or a scope that owns it. A round of a checkpoint
 * (VAN-3161) is narrower: only the person and their manager, whatever
 * else the reader holds.
 */
import type { Db } from '../db/db.ts';
import { peopleReach, type Reader } from '../authz.ts';

/** Whether event `alias` may be shown to the reader whose reach is bound at `$param`, as `timeSeenBy` gives it. */
export const TIME_SEEN = (alias: string, param: number): string => {
  const theirs = `jsonb_exists($${param}::jsonb -> 'people', ${alias}.data ->> 'userId')`;
  const hours = `(${alias}.type <> 'timed' or ($${param}::jsonb ->> 'estate')::boolean or ${theirs} or jsonb_exists($${param}::jsonb -> 'workspaces', (select ti.workspace_id from items ti where ti.id = ${alias}.item_id)))`;
  return `(${hours} and (${alias}.type <> 'checkpoint' or ${theirs}))`;
};

/** The reader's reach, as the parameter TIME_SEEN reads. */
export async function timeSeenBy(db: Db, r: Reader): Promise<string> {
  const reach = await peopleReach(db, r);
  return JSON.stringify({ estate: reach.estate, people: reach.people, workspaces: reach.workspaces });
}
