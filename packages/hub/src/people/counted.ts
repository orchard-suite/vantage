/**
 * Who counts as a person of the organization, for an admin's lists, counts,
 * and warnings (VAN-5048). An import from an issue tracker keeps every name
 * a ticket mentions, so the work under it stays whole: a workflow's own
 * account, a shared mailbox, somebody who left years ago. Such a name is a
 * person only once something else says so. They signed in, or the hub was
 * told of them another way: the directory places them, a team or a grant
 * holds them, they lead something, or an address of theirs came from
 * anywhere but a tracker. Whoever never signed in and is known one of those
 * ways counts, since they could have an agent.
 */
import type { Db } from '../db/db.ts';
import type { People } from '../shared/facts.ts';
import { stewardsOf } from '../tracking/owner.ts';

/** The people only a tracker's import names, by id: nothing else the hub's own tables hold vouches for them. */
export async function trackerNames(db: Db, orgId: string, folk: People): Promise<ReadonlySet<string>> {
  if (!folk.everyone.some((u) => u.pending && !u.disabled)) return new Set();
  const [rows, stewards] = await Promise.all([
    db.query<{ id: string }>(
      `select u.id from users u
        where u.org_id = $1 and u.pending_since is not null and u.disabled_at is null and u.merged_into is null
          and u.system_role is null and not u.is_reader and not u.can_create_workspaces
          and u.subject like 'pending:tracker:%'
          and not exists (select 1 from person_addresses a where a.user_id = u.id and a.source <> 'tracker')
          and not exists (select 1 from person_places x where x.org_id = $1 and (x.user_id = u.id or x.address = lower(u.email) or x.address in (select a.address from person_addresses a where a.user_id = u.id)))
          and not exists (select 1 from person_roles x where x.org_id = $1 and x.user_id = u.id)
          and not exists (select 1 from person_managers x where x.org_id = $1 and (x.user_id = u.id or x.manager_id = u.id))
          and not exists (select 1 from person_time_ids x where x.org_id = $1 and x.user_id = u.id)
          and not exists (select 1 from team_members x where x.org_id = $1 and x.user_id = u.id)
          and not exists (select 1 from space_leads x where x.org_id = $1 and x.user_id = u.id)
          and not exists (select 1 from workspaces x where x.org_id = $1 and x.owner_user_id = u.id)
          and not exists (select 1 from grants x where x.org_id = $1 and x.subject_kind = 'user' and x.subject_id = u.id)
          and not exists (select 1 from filers x where x.org_id = $1 and x.subject_kind = 'user' and x.subject_id = u.id)
          and not exists (select 1 from desk_people x where x.org_id = $1 and x.subject_kind = 'user' and x.subject_id = u.id)
          and not exists (select 1 from analytics_grants x where x.org_id = $1 and x.subject_kind = 'user' and x.subject_id = u.id)`,
      [orgId],
    ),
    stewardsOf(db, orgId),
  ]);
  const leads = new Set([...stewards.values()].flatMap((o) => (o?.kind === 'user' ? [o.id] : [])));
  return new Set(rows.flatMap((r) => (leads.has(r.id) ? [] : [r.id])));
}
