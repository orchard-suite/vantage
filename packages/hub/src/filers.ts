/**
 * Who files into a space's request kind (VAN-2027). Filing is a roster of
 * its own, apart from the grants that open a space: a filer files a
 * request, with its title and body, and opens nothing else there, so no
 * reader of grants and no sync of the scope tree ever meets one. Members
 * file too: anyone the space opens to. A subject holds one role in a
 * space, so naming a filer takes away their grant, and granting a member
 * takes away their filer row. The organization's row is the open door,
 * which a space gets with its first request kind.
 *
 * A stakeholder (VAN-3155 point 13) is the roster's second standing: they
 * file as a filer does, and also read the space's open requests and its
 * roadmap in the public view. A team space's owner's managers are its
 * stakeholders though nobody names them, unless it gives them more.
 *
 * A person's own space is a desk of one (VAN-3155 point 19): it keeps no
 * roster, and only the person's manager and a Platform admin file there.
 */
import type { Lane } from '@vantage/model';
import type { Principal } from './auth/principal.ts';
import { memberTeams } from './auth/identity.ts';
import { scopeReaches } from './auth/principal.ts';
import { randomId } from './crypto.ts';
import { maybe, type Db } from './db/db.ts';
import { badRequest, forbidden } from './http.ts';
import { once } from './load/loader.ts';
import { deskSql, LANE_READS, laneSql, managersHold, managerStakeSql, ownManagerSql, stakedSpacesSql, stakeholderSql, writerSql } from './tracking/sql-rules.ts';

export type SubjectKind = 'user' | 'team' | 'org';

/** What the roster makes of a subject it names. */
export type FilerRole = 'filer' | 'stakeholder';

export const isFilerRole = (role: string): role is FilerRole => role === 'filer' || role === 'stakeholder';

/** How a person stands in a space: one of its members, one of its stakeholders, one of its filers, the manager of the person whose own space it is, a Platform admin it gives nothing, or none of these. */
export type AskerStanding = 'member' | FilerRole | 'manager' | 'admin' | 'neither';

/** A space as these checks read it. */
export interface Space {
  readonly id: string;
  readonly org_id: string;
  readonly kind: string;
  readonly owner_user_id: string | null;
}

const SUBJECT = `((subject_kind = 'org' and subject_id = $2) or (subject_kind = 'user' and subject_id = $3) or (subject_kind = 'team' and subject_id = any($4::text[])))`;

/** Refuses a place on the roster of a person's own space, which keeps none. */
export function refuseOwnRoster(space: Pick<Space, 'kind'>, role: string): void {
  if (space.kind === 'personal' && isFilerRole(role)) throw badRequest("a person's own space names nobody who files requests: only the person's manager and a Platform admin file there (VAN-3155); ask a team's space for what belongs to a team");
}

/** Adds a row to the roster, leaving any grant the subject holds as it is; a person's own space takes none. A row that is there is never lowered: a stakeholder named a filer again stays one. */
export async function addFiler(db: Db, orgId: string, workspaceId: string, kind: SubjectKind, subjectId: string, role: FilerRole = 'filer'): Promise<void> {
  await db.query(
    "insert into filers (id, org_id, workspace_id, subject_kind, subject_id, role) select $1, $2, w.id, $4, $5, $6 from workspaces w where w.id = $3 and w.kind <> 'personal' on conflict (workspace_id, subject_kind, subject_id) do update set role = excluded.role where excluded.role = 'stakeholder' and filers.role <> 'stakeholder'",
    [randomId(), orgId, workspaceId, kind, subjectId, role],
  );
}

/** Names a filer or a stakeholder, in place of any other role the subject holds there; the space's owner stays its owner. */
export async function setFiler(db: Db, space: Space, kind: SubjectKind, subjectId: string, role: FilerRole): Promise<void> {
  refuseOwnRoster(space, role);
  if (kind === 'user' && subjectId === space.owner_user_id) return;
  await db.query('delete from grants where workspace_id = $1 and subject_kind = $2 and subject_id = $3', [space.id, kind, subjectId]);
  await db.query(
    'insert into filers (id, org_id, workspace_id, subject_kind, subject_id, role) values ($1, $2, $3, $4, $5, $6) on conflict (workspace_id, subject_kind, subject_id) do update set role = excluded.role where filers.role <> excluded.role',
    [randomId(), space.org_id, space.id, kind, subjectId, role],
  );
}

/** Takes a subject's row on the roster away, as a grant to them is set: a member files already. */
export async function dropFiler(db: Db, workspaceId: string, kind: SubjectKind, subjectId: string): Promise<void> {
  await db.query('delete from filers where workspace_id = $1 and subject_kind = $2 and subject_id = $3', [workspaceId, kind, subjectId]);
}

/** Opens a space's door to the organization, as its first request kind is saved; a person's own space has none. */
export const openDoor = (db: Db, orgId: string, workspaceId: string): Promise<void> => addFiler(db, orgId, workspaceId, 'org', orgId);

/** How a person stands in a space, from its owner, its grants, its filers, and who manages its owner. */
export async function standingIn(db: Db, space: Space, userId: string, teamIds?: readonly string[]): Promise<AskerStanding> {
  if (space.owner_user_id === userId) return 'member';
  if (space.kind === 'personal' && (await maybe(db, `select 1 as x where ${ownManagerSql('$1::text', '$2::text')}`, [space.id, userId]))) return 'manager';
  const params = [space.id, space.org_id, userId, [...(teamIds ?? (await memberTeams(db, userId, space.org_id)))]];
  if (await maybe(db, `select 1 as x from grants where workspace_id = $1 and ${SUBJECT} limit 1`, params)) return 'member';
  if (await maybe(db, `select 1 as x where ${deskSql('$1::text', '$2::text')}`, [space.id, userId])) return 'member';
  const named = await maybe<{ files: boolean; stakes: boolean }>(
    db,
    `select exists (select 1 from filers where workspace_id = $1 and ${SUBJECT}) as files, exists (select 1 from filers where workspace_id = $1 and role = 'stakeholder' and ${SUBJECT}) or ${managerStakeSql('$1::text', '$3::text')} as stakes`,
    params,
  );
  return named?.stakes ? 'stakeholder' : named?.files ? 'filer' : (await isAdmin(db, userId)) ? 'admin' : 'neither';
}

const isAdmin = async (db: Db, userId: string): Promise<boolean> => (await maybe(db, "select 1 as x from users where id = $1 and system_role = 'platform'", [userId])) !== undefined;

/** Whether a person may file a request into a space. Into a person's own, only their manager and a Platform admin do: never the person, nor anyone they let in. */
export async function filesInto(db: Db, space: Space, userId: string, teamIds?: readonly string[]): Promise<boolean> {
  const stands = await standingIn(db, space, userId, teamIds);
  if (space.kind !== 'personal') return stands !== 'neither';
  return stands === 'manager' || stands === 'admin' || (stands === 'member' && (await isAdmin(db, userId)));
}

/** What a stakeholder may do, as every refusal to one says it. */
export const stakeholderText = (space: string): string => `you are a stakeholder of ${space}: you file and watch, you read its open requests and its roadmap in the public view (guide#stakeholders), and you change nothing else there`;

/** Throws 403 that names the standing when the caller is a stakeholder of the space: for a write there that no request makes. */
export async function refuseStakeholder(db: Db, p: Pick<Principal, 'userId' | 'token' | 'module'>, workspaceId: string): Promise<void> {
  if (p.module || p.token?.kind === 'automation') return;
  const space = await maybe<{ name: string }>(db, `select w.name from workspaces w where w.id = $1 and w.disabled_at is null and ${stakeholderSql('$1', '$2')}`, [workspaceId, p.userId]);
  if (space) throw forbidden(stakeholderText(space.name));
}

/** How a request's asker stands in the space that holds it, read now (VAN-2027). */
export async function askerStanding(db: Db, workspaceId: string, userId: string): Promise<AskerStanding> {
  // Asked once a request for each space and asker, so a page of cards with the same asker reads it once.
  return once(`asker-standing\n${workspaceId}\n${userId}`, ['workspaces', 'grants', 'filers', 'team_members', 'person_managers', 'users', 'desk_people'], async () => {
    const space = await maybe<Space>(db, 'select id, org_id, kind, owner_user_id from workspaces where id = $1', [workspaceId]);
    return space ? standingIn(db, space, userId) : 'neither';
  });
}

/** The lane a person enters in a space (VAN-3155 point 1): the first of its lanes that holds them, else its last, read now. A person's own space puts nobody but their manager in one. The card, the gate, and the answer a product gets all read this one rule. */
export async function laneOf(db: Db, workspaceId: string, userId: string): Promise<Lane | undefined> {
  return once(`lane\n${workspaceId}\n${userId}`, LANE_READS, async () => (await maybe<{ lane: Lane | null }>(db, `select ${laneSql('$1::text', '$2::text')} as lane`, [workspaceId, userId]))?.lane ?? undefined);
}

/** Whether a person's own filing takes work on in a space (VAN-3214): they write the space, and their lane is not weighed first. */
export async function takesOn(db: Db, workspaceId: string, userId: string): Promise<boolean> {
  if ((await laneOf(db, workspaceId, userId))?.gate.weigh) return false;
  return (await maybe(db, `select 1 as x where ${writerSql('$1::text', '$2::text')}`, [workspaceId, userId])) !== undefined;
}

/** One stakeholder of a space: a person, a team, or the organization named one, or a person who manages its owner. */
export interface Stakeholder {
  readonly workspaceId: string;
  readonly kind: SubjectKind;
  readonly id: string;
  /** Nobody named them: they manage the space's owner. */
  readonly manages?: true;
}

/** Every stakeholder of the organization's spaces in service, or of one space: whom an access review lists. A manager the space names, or gives a role of their own, is not told twice. */
export async function stakeholdersIn(db: Db, orgId: string, workspaceId?: string): Promise<Stakeholder[]> {
  const rows = await db.query<{ workspace_id: string; kind: SubjectKind; id: string; manages: boolean }>(
    `with recursive w as (select id, owner_user_id, ${managersHold('w')} as held from workspaces w where w.org_id = $1 and w.disabled_at is null and ($2::text is null or w.id = $2)),
        up (ws, id) as (select w.id, pm.manager_id from w join person_managers pm on pm.org_id = $1 and pm.user_id = w.owner_user_id where w.held union select up.ws, pm.manager_id from up join person_managers pm on pm.org_id = $1 and pm.user_id = up.id)
      select f.workspace_id, f.subject_kind as kind, f.subject_id as id, false as manages from filers f join w on w.id = f.workspace_id where f.role = 'stakeholder'
      union all select up.ws, 'user', up.id, true from up join w on w.id = up.ws join users u on u.id = up.id and u.disabled_at is null
        where up.id is distinct from w.owner_user_id
          and not exists (select 1 from filers f where f.workspace_id = up.ws and f.role = 'stakeholder' and f.subject_kind = 'user' and f.subject_id = up.id)
          and not exists (select 1 from grants g where g.workspace_id = up.ws and (g.subject_kind = 'org' or (g.subject_kind = 'user' and g.subject_id = up.id) or (g.subject_kind = 'team' and exists (select 1 from team_members m where m.team_id = g.subject_id and m.user_id = up.id))))
      order by 1, 4, 2, 3`,
    [orgId, workspaceId ?? null],
  );
  return rows.map((r) => ({ workspaceId: r.workspace_id, kind: r.kind, id: r.id, ...(r.manages ? { manages: true as const } : {}) }));
}

/** The spaces a person is a stakeholder of and nothing more, by name: where they may look, for a list of their places. */
export async function stakeSpaces(db: Db, p: Pick<Principal, 'orgId' | 'userId' | 'teamIds' | 'token' | 'module'>, open: readonly string[]): Promise<{ readonly slug: string; readonly name: string }[]> {
  if (p.module || p.token?.kind === 'automation') return [];
  return db.query<{ slug: string; name: string }>(`select w.slug, w.name from workspaces w where w.org_id = $1 and w.disabled_at is null and w.id = any(${stakedSpacesSql('$2::text', '$3')}) and not (w.id = any($4::text[])) order by w.name, w.slug`, [p.orgId, p.userId, [...p.teamIds], [...open]]);
}

/** Where to ask for a way in: the space's owner, or its authors when it has none. */
export async function whomToAsk(db: Db, space: Space & { readonly name: string }): Promise<string> {
  const owner = space.owner_user_id ? await maybe<{ email: string | null }>(db, 'select email from users where id = $1', [space.owner_user_id]) : undefined;
  return owner?.email ? `its owner, ${owner.email},` : 'one of its authors';
}

/**
 * A request is a space's front door (VAN-3029): throws 403 unless the
 * caller, or for an app the asker it names, may file into the space, as
 * one of its members, its stakeholders, or its filers. A caller a team's space opens to is let in
 * before this; into a person's own space only their manager files. An automation token files only where its scope reaches,
 * and a Platform admin files anywhere.
 */
export async function requireFiles(db: Db, p: Principal, workspaceId: string, o: { readonly asker?: string } = {}): Promise<void> {
  const space = await maybe<Space & { readonly name: string }>(db, 'select id, org_id, kind, owner_user_id, name from workspaces where id = $1', [workspaceId]);
  if (!space) throw forbidden('that space is gone');
  if (p.token?.kind === 'automation' && !p.module && !scopeReaches(p.token.scope, space.id)) throw forbidden(`this token's scope does not reach ${space.name}, so it files no request there`);
  const userId = o.asker ?? p.userId;
  const teams = o.asker ? undefined : p.teamIds;
  if (await filesInto(db, space, userId, teams)) return;
  const who = o.asker ? 'the person this request is for' : 'you';
  if (space.kind === 'personal') {
    if (space.owner_user_id === userId) throw forbidden(`${space.name} is ${o.asker ? "that person's" : 'your'} own space, which takes requests from ${o.asker ? 'their' : 'your'} manager alone (VAN-3155); add what ${o.asker ? 'they' : 'you'} will do yourself to its Tasks or its Work`);
    throw forbidden(`${who} may not file requests into ${space.name}: it is a person's own space, and only their manager and a Platform admin file there (VAN-3155); ask the space of their team for work that belongs to the team`);
  }
  throw forbidden(`${who} may not file requests into ${space.name}: only its members, its stakeholders, and the filers it names do (VAN-2027); ask ${await whomToAsk(db, space)} to add ${o.asker ? 'them' : 'you'} as a filer, or a member to file it`);
}
