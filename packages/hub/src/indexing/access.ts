/**
 * Who may find an indexed item (VAN-3084): never anyone Vantage would not
 * show it to. A personal workspace grants only its owner, by their object
 * id in the identity provider. A team workspace whose audience is one
 * identity-provider group (its only group, holding its owner and every
 * person granted besides) grants that group, when the group is known by
 * its object id; a group known by its display name cannot be granted, as
 * the index takes only object ids. Any
 * other team workspace grants its members group, which the index keeps
 * equal to the people its grants reach (`syncAccess`). People without an
 * object id, and disabled people, are in no list; a workspace whose list
 * would name nobody yields nothing to the index. A person's object id is
 * kept at sign-in, or found by email in the index's identity provider
 * (`fillObjectIds`) when they have not signed in since.
 */
import type { WorkspaceKind } from '../authz.ts';
import type { AccessEntry, IndexTarget, MembersChange } from '@vantage/publish';
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';

/** The workspace fields an access list and an indexed item read. */
export interface IndexWorkspace {
  readonly id: string;
  readonly org_id: string;
  readonly slug: string;
  readonly kind: WorkspaceKind;
  readonly owner_user_id: string | null;
  /** The owner's email, or empty. */
  readonly owner_email: string;
}

export interface Access {
  /** Who may find the workspace's things; empty yields nothing to the index. */
  readonly acl: readonly AccessEntry[];
  /** The object ids its members group holds, when the list names that group. */
  readonly members: readonly string[] | null;
}

/** A group object id; a groups claim may carry display names instead. */
const OBJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Ws = Pick<IndexWorkspace, 'id' | 'org_id' | 'kind' | 'owner_user_id'>;

/** The access list of everything in a workspace, worked out from its owner and grants now. */
export async function accessOf(db: Db, ws: Ws): Promise<Access> {
  if (ws.kind === 'personal') {
    const owner = ws.owner_user_id ? (await db.query<{ object_id: string }>('select object_id from users where id = $1 and disabled_at is null and object_id is not null', [ws.owner_user_id]))[0] : undefined;
    return { acl: owner ? [{ kind: 'person', objectId: owner.object_id }] : [], members: null };
  }
  // The audience is one identity-provider group when one such team is its only group, and every person granted besides, its owner too, is in it.
  const grants = await db.query<{ subject_kind: 'user' | 'team' | 'org'; external_group: string | null; in_team: boolean }>(
    `with team as (select t.id, t.external_group from grants g join teams t on t.id = g.subject_id where g.workspace_id = $1 and g.subject_kind = 'team')
     select g.subject_kind, (select external_group from team limit 1) as external_group,
            (g.subject_kind <> 'user' or exists (select 1 from team_members m where m.team_id = (select id from team limit 1) and m.user_id = g.subject_id)) as in_team
       from grants g where g.workspace_id = $1
     union all
     select 'user', null, exists (select 1 from team_members m where m.team_id = (select id from team limit 1) and m.user_id = $2) where $2::text is not null`,
    [ws.id, ws.owner_user_id],
  );
  const teams = grants.filter((g) => g.subject_kind === 'team');
  const group = teams.length === 1 && !grants.some((g) => g.subject_kind === 'org') && grants.every((g) => g.in_team) ? teams[0]!.external_group : null;
  if (group && OBJECT_ID.test(group)) return { acl: [{ kind: 'group', groupId: group }], members: null };
  const members = await db.query<{ object_id: string }>(
    `select distinct u.object_id from users u
      where u.org_id = $1 and u.disabled_at is null and u.object_id is not null and (
        u.id = $3
        or exists (select 1 from grants g where g.workspace_id = $2 and (
          (g.subject_kind = 'user' and g.subject_id = u.id)
          or (g.subject_kind = 'org' and g.subject_id = u.org_id)
          or (g.subject_kind = 'team' and g.subject_id in (select m.team_id from team_members m where m.user_id = u.id)))))
      order by u.object_id`,
    [ws.org_id, ws.id, ws.owner_user_id],
  );
  return { acl: [{ kind: 'members', workspaceId: ws.id }], members: members.map((m) => m.object_id) };
}

/** Each workspace's access, worked out once for one pass. */
export type AccessCache = (ws: Ws) => Promise<Access>;

export function accessCache(db: Db): AccessCache {
  const seen = new Map<string, Promise<Access>>();
  return (ws) => {
    const at = seen.get(ws.id) ?? accessOf(db, ws);
    seen.set(ws.id, at);
    return at;
  };
}

export interface AccessSynced {
  /** Workspaces whose access list changed, each with the list to keep once everything in them is queued again (`keepAccess`). */
  readonly changed: ReadonlyMap<string, string>;
  /** Workspaces whose members group the index did not take, each with why. */
  readonly failed: ReadonlyMap<string, string>;
}

/**
 * Brings each workspace's members group in the index in step with its
 * members, from the hub's own record of whom the group holds, and says
 * which workspaces' access lists changed since the index last took them.
 * A workspace out of service keeps nobody in its group. A workspace in
 * `whole` has every member sent again, so a group the index lost is mended.
 */
export async function syncAccess(db: Db, orgId: string, target: IndexTarget, tctx: Parameters<IndexTarget['syncMembers']>[0], workspaceIds: readonly string[], cache: AccessCache, whole: ReadonlySet<string> = new Set()): Promise<AccessSynced> {
  const changed = new Map<string, string>();
  const failed = new Map<string, string>();
  const plans: { change: MembersChange; want: readonly string[] }[] = [];
  for (const id of new Set(workspaceIds)) {
    const ws = (await db.query<Ws>('select id, org_id, kind, owner_user_id from workspaces where id = $1 and disabled_at is null', [id]))[0];
    const access = ws ? await cache(ws) : { acl: [], members: null };
    const acl = JSON.stringify(access.acl);
    const held = (await db.query<{ acl: string }>('select acl from index_access where workspace_id = $1', [id]))[0];
    if (held?.acl !== acl) changed.set(id, acl);
    const want = access.members ?? [];
    const had = new Set((await db.query<{ object_id: string }>('select object_id from index_members where workspace_id = $1', [id])).map((r) => r.object_id));
    const add = want.filter((o) => whole.has(id) || !had.has(o));
    const remove = [...had].filter((o) => !want.includes(o));
    plans.push({ change: { workspaceId: id, add, remove }, want });
  }
  const send = plans.filter((p) => p.change.add.length || p.change.remove.length);
  let done = new Set(plans.filter((p) => !send.includes(p)).map((p) => p.change.workspaceId));
  if (send.length) {
    try {
      const r = await target.syncMembers(tctx, send.map((p) => p.change));
      done = new Set([...done, ...r.done]);
      for (const f of r.failed) failed.set(f.id, f.reason);
    } catch (err) {
      for (const p of send) failed.set(p.change.workspaceId, (err as Error).message);
    }
  }
  for (const p of plans) {
    const id = p.change.workspaceId;
    if (!done.has(id)) {
      if (!failed.has(id)) failed.set(id, 'the index did not take its members');
      continue;
    }
    await db.transaction(async (tx) => {
      await tx.query('delete from index_members where workspace_id = $1', [id]);
      if (p.want.length) await tx.query('insert into index_members (org_id, workspace_id, object_id) select $1, $2, unnest($3::text[])', [orgId, id, p.want]);
    });
  }
  return { changed, failed };
}

/** Records the access list the index now holds for a workspace's things. */
export async function keepAccess(db: Db, orgId: string, workspaceId: string, acl: string): Promise<void> {
  await db.query('insert into index_access (org_id, workspace_id, acl) values ($1, $2, $3) on conflict (workspace_id) do update set acl = excluded.acl, updated_at = now()', [orgId, workspaceId, acl]);
}

/**
 * Asks the index's identity provider for the object id of each active
 * person who has none, by their email, and keeps each one it names alone.
 * A person it does not name, or names twice, stays out of every list, as
 * does an id another person already holds. Says how many were kept.
 */
export async function fillObjectIds(db: Db, orgId: string, target: IndexTarget, tctx: Parameters<IndexTarget['objectIds']>[0], log: Logger): Promise<number> {
  const missing = await db.query<{ id: string; email: string }>("select id, email from users where org_id = $1 and disabled_at is null and object_id is null and coalesce(email, '') <> ''", [orgId]);
  if (!missing.length) return 0;
  let found: ReadonlyMap<string, string>;
  try {
    found = await target.objectIds(tctx, [...new Set(missing.map((m) => m.email))]);
  } catch (err) {
    log.warn('index.people.failed', { asked: missing.length, error: err as Error });
    return 0;
  }
  let kept = 0, taken = 0;
  for (const m of missing) {
    const oid = found.get(m.email);
    if (!oid) continue;
    const rows = await db.query<{ id: string }>('update users set object_id = $3 where id = $1 and object_id is null and not exists (select 1 from users o where o.org_id = $2 and o.object_id = $3) returning id', [m.id, orgId, oid]);
    if (rows.length) kept++;
    else taken++;
  }
  log.info('index.people', { asked: missing.length, found: found.size, kept, taken });
  return kept;
}
