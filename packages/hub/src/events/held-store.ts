/**
 * Mail from someone outside that waits for a space's team (VAN-3163 point
 * 2), as its rows are kept: the whole mail with its secrets cut out, so it
 * is filed later as it would have been the day it came. Its files stay with
 * Dispatch until then, which keeps them for 30 days.
 */
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';
import { enqueue } from '../worker/jobs.ts';
import type { Event, MailData } from './answers.ts';
import { sweeper, type Cut } from './swept.ts';

/** Why a mail waits: no list of the space knows its sender, or the catalog did not answer. */
export type HeldWhy = 'unknown' | 'unanswered';

/** One held mail. */
export interface HeldMail {
  readonly id: string;
  readonly org_id: string;
  readonly workspace_id: string;
  readonly client: string;
  readonly source: string;
  readonly event_id: string;
  readonly sender: string;
  readonly data: MailData;
  readonly cut: Cut;
  readonly why: HeldWhy;
  /** The lane and the thing of its list a team member tied the sender to, while the catalog adds them. */
  readonly lane: string | null;
  readonly thing: string | null;
  readonly tied_by: string | null;
  readonly run: string | null;
  readonly run_link: string | null;
  readonly tries: number;
  readonly at: Date;
}

/** Holds a mail; one sent again is the one held. */
export async function holdMail(db: Db, m: { readonly orgId: string; readonly workspaceId: string; readonly client: string; readonly event: Event; readonly sender: string; readonly why: HeldWhy }, d: MailData): Promise<void> {
  const sweep = sweeper();
  const apart = sweeper();
  const text = sweep.take(d.text);
  // The words apart from what they quote are the same words, so what is cut from them is counted once.
  const data: MailData = { ...d, text, ...(d.subject !== undefined ? { subject: sweep.take(d.subject) } : {}), ...(d.thread ? { thread: { ...d.thread, ...(d.thread.text !== undefined ? { text: apart.take(d.thread.text) } : {}) } } : {}), files: d.files.map((f) => ({ ...f, name: apart.take(f.name) })) };
  await db.query('insert into held_mails (id, org_id, workspace_id, client, source, event_id, sender, data, cut, why) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) on conflict (org_id, source, event_id) do nothing', [randomId(), m.orgId, m.workspaceId, m.client, m.event.source, m.event.id, m.sender, JSON.stringify(data), JSON.stringify(sweep.cut()), m.why]);
}

/** Keeps the lane the catalog said someone who wrote is in now (`laneSql`): theirs alone, never the list. */
export async function keepLane(db: Db, workspaceId: string, userId: string, lane: string): Promise<void> {
  await db.query('insert into lane_contacts (workspace_id, user_id, lane) values ($1, $2, $3) on conflict (workspace_id, user_id) do update set lane = excluded.lane, at = now() where lane_contacts.lane <> excluded.lane', [workspaceId, userId, lane]);
}

/** SQL for a held mail the hub itself tries again: the catalog did not answer, or a team member tied its sender and the catalog has yet to add them. */
export const TRIED = "(why = 'unanswered' or run is not null)";

/** SQL for the organizations with mail to try again, an arm of the schedule's one net (`NET_ORGS`). */
export const HELD_ORGS = `select distinct org_id, 'held' from held_mails where ${TRIED}`;

export async function queueHeld(db: Db, orgId: string): Promise<void> {
  await enqueue(db, { orgId, kind: 'held-mail', payload: {}, dedupeKey: `held-mail:${orgId}` });
}

/** Whether a held mail waits on one of these runs. */
export const heldForRuns = async (db: Db, orgId: string, runs: readonly string[]): Promise<boolean> => (await db.query('select 1 from held_mails where org_id = $1 and run = any($2::text[]) limit 1', [orgId, runs])).length > 0;
