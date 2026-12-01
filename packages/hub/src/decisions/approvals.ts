/**
 * Rulers' approvals of a proposal's revision (VAN-2016). Under a policy that
 * needs more than one ruler, each accept is kept here against the revision
 * it read; an edit makes a new revision, and older approvals stop counting.
 * A deputy's approval counts for the ruler they stand for.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';

/** One approval as a reader sees it: who gave it, the ruler a deputy gave it for, the agent that acted, and when (ISO). */
export interface Approval {
  readonly by: string;
  readonly for: string | null;
  readonly agent: string | null;
  readonly at: string;
}

/** The revision a proposal stands at: the one its approvals must name. */
export async function headRevision(db: Db, id: string): Promise<string | null> {
  return (await maybe<{ id: string }>(db, 'select id from decision_revisions where decision_id = $1 order by created_at desc, id desc limit 1', [id]))?.id ?? null;
}

const HEAD = '(select r.id from decision_revisions r where r.decision_id = a.decision_id order by r.created_at desc, r.id desc limit 1)';

/** The approvals of each record's current revision, by record id. */
export async function approvalsFor(db: Db, ids: readonly string[]): Promise<Map<string, Approval[]>> {
  const out = new Map<string, Approval[]>();
  if (!ids.length) return out;
  const rows = await db.query<{ decision_id: string; by: string; for: string | null; agent: string | null; at: Date }>(
    `select a.decision_id, coalesce(lower(u.email), u.display_name, u.subject) as by, coalesce(lower(f.email), f.display_name, f.subject) as for, a.agent, a.at
       from decision_approvals a join users u on u.id = a.user_id left join users f on f.id = a.for_user
      where a.decision_id = any($1::text[]) and a.revision_id = ${HEAD} order by a.at`,
    [[...ids]],
  );
  for (const r of rows) out.set(r.decision_id, [...(out.get(r.decision_id) ?? []), { by: r.by, for: r.for, agent: r.agent, at: new Date(r.at).toISOString() }]);
  return out;
}

/** The ids of the records whose current revision this person already approved. */
export async function approvedBy(db: Db, userId: string, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db.query<{ decision_id: string }>(`select a.decision_id from decision_approvals a where a.user_id = $1 and a.decision_id = any($2::text[]) and a.revision_id = ${HEAD}`, [userId, [...ids]]);
  return new Set(rows.map((r) => r.decision_id));
}

/** How many different rulers approved the record's current revision. */
export async function approvalCount(db: Db, id: string, revision: string): Promise<number> {
  return (await db.query<{ n: number }>('select count(distinct coalesce(for_user, user_id))::int as n from decision_approvals where decision_id = $1 and revision_id = $2', [id, revision]))[0]?.n ?? 0;
}
