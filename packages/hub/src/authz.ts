/**
 * Authorization: org admin reaches everything; otherwise a workspace role
 * comes from ownership or a grant to the person, one of their teams, or
 * the organization. An org reader (VAN-3081) reaches every workspace too,
 * as a viewer wherever their own grants give them nothing more, so the
 * role itself changes nothing. What a person reaches and what is theirs
 * differ only for admins and readers: their library (sidebar, home,
 * search, lists) holds the workspaces they own or were shared, and the
 * admin console or the estate zoom holds the rest. An automation token reaches one workspace, a set, or every
 * workspace its maker is a member of, at its role, never past its maker
 * (VAN-2014).
 * Numbers about a person (load, pace, time, and utilization by person) need
 * more than a workspace role (VAN-3094): they open to the person, their
 * manager, org admins, org readers, and holders of an analytics grant on
 * the workspace or on a scope that owns it.
 * TEAM_WORKSPACES decides who may make team workspaces. Deleting a
 * diagram takes the author role and the workspace's delete rule.
 */
import { once } from './load/loader.ts';
import { closedAnswer } from './identity/reach.ts';
import type { Db } from './db/db.ts';
import { maybe } from './db/db.ts';
import { scopeReaches, type Principal, type Role } from './auth/principal.ts';
import type { Config } from './config.ts';
import { forbidden, notFound, unauthorized } from './http.ts';
import { liveWorkspace } from './in-service.ts';
import { auditRow } from './audit.ts';
import { randomId } from './crypto.ts';

/** Whether a reader opens the Control room (VAN-5048): an org admin, who acts, or an org reader, who reads. */
export const opensHub = (p: Pick<Principal, 'admin' | 'reader'>): boolean => p.admin || p.reader === true;
import { fenceWrite, markRead, marks } from './areas/mark.ts';
import { jobFence } from './jobs/fence.ts';

/** A person's own space, a team's, or the restricted area inside a person's space (VAN-2025). */
export type WorkspaceKind = 'personal' | 'team' | 'area';

export interface WorkspaceRow {
  readonly id: string;
  readonly org_id: string;
  readonly kind: WorkspaceKind;
  readonly name: string;
  readonly slug: string;
  readonly owner_user_id: string | null;
  readonly settings: Record<string, unknown>;
  /** The owner scope it belongs to; null is the whole estate (VAN-3017). */
  readonly scope: string | null;
  /** The program it serves, a second axis beside its owner; null when it serves none (VAN-3017). */
  readonly program: string | null;
  /** Its classification level; null is internal (VAN-2015). */
  readonly level: string | null;
  /** The prefix of the kind that holds its work (VAN-2015). */
  readonly work_kind: string | null;
  readonly disabled_at: Date | null;
  readonly purge_after: Date | null;
  readonly created_at: Date;
  /** Its owner made it read-only without archiving it (VAN-3076). */
  readonly read_only: boolean;
  /** The native workspace a mirror sits under (VAN-3076). */
  readonly sister_id: string | null;
  /** The personal workspace whose restricted area this is (VAN-2023); null for every other workspace. */
  readonly area_of: string | null;
}

export interface AccessibleWorkspace extends WorkspaceRow {
  /** The role it acts with: viewer for everyone while the workspace is locked. */
  readonly role: Role;
  /** The role its grants give it, lock or not: what its membership and settings answer to. */
  readonly granted: Role;
  /** Whether a tracker mirror writes it now (VAN-3076). */
  readonly mirror_live: boolean;
  /** A reader the workspace does not let in reads a document a bundle of theirs holds there (VAN-3049). */
  readonly through?: 'bundle';
}

/** Why a workspace takes no change to its content: it is out of service (VAN-3077), a live mirror writes it, or its owner made it read-only (VAN-3076). */
export type Lock = 'archived' | 'mirror' | 'read-only';

/** The one lock rule: out of service first, then a live mirror, then the owner's read-only switch. */
export function workspaceLock(ws: Pick<WorkspaceRow, 'read_only' | 'disabled_at'> & { readonly mirror_live: boolean }): Lock | undefined {
  if (ws.disabled_at) return 'archived';
  if (ws.mirror_live) return 'mirror';
  if (ws.read_only) return 'read-only';
  return undefined;
}

/** What the lock rule and its refusal read of a workspace. */
export type LockedWorkspace = Pick<WorkspaceRow, 'id' | 'slug' | 'read_only' | 'disabled_at'> & { readonly mirror_live: boolean };

/** The words a refusal gives for a locked workspace. */
export async function lockText(db: Db, ws: LockedWorkspace): Promise<string> {
  const lock = workspaceLock(ws);
  if (lock === 'archived') return `${ws.slug} is archived: nothing in it changes until an org admin restores it from the admin console`;
  if (lock === 'mirror') {
    const m = await maybe<{ tracker: string; site: string; project: string }>(db, 'select tracker, site, project from workspace_mirrors where workspace_id = $1', [ws.id]);
    return `${ws.slug} is a live mirror of ${m ? `${m.tracker === 'jira' ? 'Jira' : m.tracker} project ${m.project} (${m.site})` : 'a tracker'}: only its connector writes it, until its owner cuts it over`;
  }
  return `${ws.slug} is read-only: its owner or an org admin turns that off in its settings`;
}

const RANK: Record<Role, number> = { viewer: 1, author: 2 };

function cap(role: Role, p: Principal): Role | undefined {
  const scope = p.token?.scope;
  if (p.token?.kind === 'automation') {
    if (!scope?.role) return undefined;
    return RANK[scope.role] < RANK[role] ? scope.role : role;
  }
  return role;
}

/** The level of a workspace that opens only to its own people (VAN-2015, VAN-2025). */
export const RESTRICTED = 'restricted';

/** Whether the principal reaches every workspace in the organization: an org admin, or an org reader (VAN-3081). */
export function readsEstate(p: Pick<Principal, 'admin' | 'reader'>): boolean {
  return p.admin || p.reader === true;
}

/**
 * Every workspace the principal may open, with the strongest role it holds there: for an org
 * admin or an org reader, every workspace in the organization. Use it to decide access, never to fill a list.
 */
export async function accessibleWorkspaces(db: Db, p: Principal): Promise<AccessibleWorkspace[]> {
  return once(`workspaces:open\n${JSON.stringify(p)}`, WORKSPACE_TABLES, () => listWorkspaces(db, p, { reach: readsEstate(p), listing: false })).then((all) => [...all]);
}

/**
 * The workspaces the principal opens as a person without estate reach would: their own grants,
 * their teams', and the organization's (VAN-5008). For anyone but an org admin or reader it is
 * every workspace they may open. A list that blends many workspaces reads these (VAN-3132).
 */
export async function ownWorkspaces(db: Db, p: Principal): Promise<AccessibleWorkspace[]> {
  return once(`workspaces:own\n${JSON.stringify(p)}`, WORKSPACE_TABLES, () => listWorkspaces(db, p, { reach: false, listing: false })).then((all) => [...all]);
}

/**
 * The principal's own library: the workspaces they own or were shared, by name, team, or the
 * whole organization. The same for an admin as for anyone; the rest is the admin console's.
 */
export async function memberWorkspaces(db: Db, p: Principal): Promise<AccessibleWorkspace[]> {
  return once(`workspaces:member\n${JSON.stringify(p)}`, WORKSPACE_TABLES, () => listWorkspaces(db, p, { reach: false, listing: true })).then((all) => [...all]);
}

/** A job template's agent, which reaches the workspaces its template is installed in and holds its token's role there (VAN-3106). */
export const installsReach = (p: Principal): boolean => p.token?.kind === 'automation' && p.token.scope.reach === 'installs';

/** The restricted workspaces each call has read on purpose, so its audit row is written once a call. */
const audited = new WeakMap<Principal, Set<string>>();

/** Keeps an admin's explicit read of a restricted workspace in the audit log (VAN-2023). Its owner is not told. */
async function auditRestricted(db: Db, p: Principal, ws: WorkspaceRow): Promise<void> {
  const seen = audited.get(p) ?? new Set<string>();
  if (seen.has(ws.id)) return;
  audited.set(p, seen.add(ws.id));
  await auditRow(db, { orgId: p.orgId, who: p.userId, what: 'restricted.read', surface: p.surface, target: `workspace:${ws.id}`, details: { slug: ws.slug, via: p.via } });
}

const MIRROR_LIVE = 'exists (select 1 from workspace_mirrors m where m.workspace_id = w.id and m.live) as mirror_live';

/** The tables a list of workspaces reads. */
const WORKSPACE_TABLES = ['workspaces', 'grants', 'workspace_mirrors'];

/**
 * Every live workspace in the person's organization with the rank their own grants give there:
 * 2 author, 1 viewer, 0 none. Read once a request; both lists of workspaces are cut from it.
 */
function rankedWorkspaces(db: Db, p: Principal): Promise<readonly (WorkspaceRow & { rank: number; mirror_live: boolean })[]> {
  const teams = [...p.teamIds].sort();
  // A workspace out of service is out of reach for everyone, admins too (VAN-3077); the admin console reads it by slug.
  return once(`workspaces:ranked\n${p.orgId}\n${p.userId}\n${teams.join(',')}`, WORKSPACE_TABLES, () =>
    db.query<WorkspaceRow & { rank: number; mirror_live: boolean }>(
      `select w.*, ${MIRROR_LIVE},
              max(case when w.owner_user_id = $2 or g.role = 'author' then 2 when g.role = 'viewer' then 1 else 0 end) as rank
         from workspaces w
         left join grants g on g.workspace_id = w.id and (
           (g.subject_kind = 'org' and g.subject_id = w.org_id)
           or (g.subject_kind = 'user' and g.subject_id = $2)
           or (g.subject_kind = 'team' and g.subject_id = any($3::text[]))
         )
        where w.org_id = $1 and ${liveWorkspace('w')}
        group by w.id
        order by w.kind desc, w.name`,
      [p.orgId, p.userId, teams],
    ),
  );
}

async function listWorkspaces(db: Db, p: Principal, opts: { reach: boolean; listing: boolean }): Promise<AccessibleWorkspace[]> {
  if (p.connector) return [];
  // Reaching every workspace keeps rank 0 ones, which an org reader opens as a viewer.
  const keepAll = opts.reach || installsReach(p);
  const rows = (await rankedWorkspaces(db, p)).filter((r) => keepAll || Number(r.rank) > 0);
  const out: AccessibleWorkspace[] = [];
  for (const { rank, ...r } of rows) {
    if (p.token?.kind === 'automation' && !scopeReaches(p.token.scope, r.id)) continue;
    // An agent finds a person's area only by its name, never in a list or a search, so every read of it marks its run (VAN-2023).
    if (r.area_of && opts.listing && marks(p)) continue;
    // An admin who views the hub as its person never sees their area (VAN-2023).
    if (r.area_of && p.viewAs) continue;
    // A restricted workspace opens only to its own people (VAN-2023, VAN-2025): estate reach and a job's own agent leave it out, unless an admin asks for it on purpose, and then only to read.
    if (r.level === RESTRICTED && Number(rank) === 0) {
      if (!p.restrictedRead) continue;
      await auditRestricted(db, p, r);
      out.push({ ...r, granted: 'viewer', role: 'viewer' });
      continue;
    }
    // An admin holds author everywhere, also in a workspace that shares only viewer with them; a job's install is its template agent's grant (VAN-3106).
    const granted = cap(Number(rank) >= 2 || p.admin || installsReach(p) ? 'author' : 'viewer', p);
    // A locked workspace takes no change to its content from anyone (VAN-3076): every caller acts there as a viewer.
    if (granted) out.push({ ...r, granted, role: workspaceLock(r) ? 'viewer' : granted });
  }
  return out;
}

export async function workspaceRole(db: Db, p: Principal, workspaceId: string): Promise<Role | undefined> {
  const all = await accessibleWorkspaces(db, p);
  return all.find((w) => w.id === workspaceId)?.role;
}

export async function workspaceBySlug(db: Db, orgId: string, slug: string): Promise<WorkspaceRow | undefined> {
  return once(`workspace:slug\n${orgId}\n${slug}`, ['workspaces'], () => maybe<WorkspaceRow>(db, 'select * from workspaces where org_id = $1 and slug = $2', [orgId, slug]));
}

/**
 * How a check reads the role: `content` (the default) is the role a caller
 * acts with on what the workspace holds, viewer while it is locked;
 * `membership` is the role its grants give, for who may open it and how it
 * is set up, which a lock never stops (VAN-3076).
 */
export interface RoleCheck {
  readonly over?: 'content' | 'membership';
  /** The caller takes a thing out of this workspace into another. A marked run may: its mark fences the place the thing goes to, which the caller checks as a write (VAN-2025). */
  readonly leaving?: boolean;
}

async function checked(db: Db, ws: AccessibleWorkspace, role: Role, o: RoleCheck): Promise<AccessibleWorkspace> {
  const held = o.over === 'membership' ? ws.granted : ws.role;
  if (RANK[held] >= RANK[role]) return ws;
  if (RANK[ws.granted] >= RANK[role]) throw forbidden(await lockText(db, ws));
  throw forbidden(`${role} role required`);
}

/**
 * Throws 401 or 403 or 404 unless the principal holds at least `role` on the workspace. A workspace
 * that exists but is not theirs is a 403 that names who can grant access, never not found, unless it
 * is out of service or hides what it holds (VAN-3045).
 */
export async function requireWorkspace(db: Db, p: Principal | undefined, slug: string, role: Role, o: RoleCheck = {}): Promise<AccessibleWorkspace> {
  if (!p) throw unauthorized();
  const row = await workspaceBySlug(db, p.orgId, slug);
  if (!row) throw notFound('workspace');
  const ws = (await accessibleWorkspaces(db, p)).find((w) => w.id === row.id);
  if (!ws) throw await closedAnswer(db, row.id, `workspace ${row.slug}`);
  return fenced(db, p, await checked(db, ws, role, o), role, o);
}

/** Like requireWorkspace, for a workspace the caller reached through a document id. */
export async function requireWorkspaceById(db: Db, p: Principal, workspaceId: string, role: Role, o: RoleCheck = {}): Promise<AccessibleWorkspace> {
  const all = await accessibleWorkspaces(db, p);
  const ws = all.find((w) => w.id === workspaceId);
  if (!ws) throw await closedAnswer(db, workspaceId, 'the workspace');
  return fenced(db, p, await checked(db, ws, role, o), role, o);
}

/** An agent run that reads a restricted area is marked, and a marked run writes only in restricted workspaces (VAN-2023). A fenced job's run writes only in its person's own spaces (VAN-2024). */
async function fenced(db: Db, p: Principal, ws: AccessibleWorkspace, role: Role, o: RoleCheck): Promise<AccessibleWorkspace> {
  if (role === 'viewer') await markRead(db, p, ws);
  else {
    if (!o.leaving) await fenceWrite(db, p, ws);
    await jobFence(db, p, ws);
  }
  return ws;
}

/**
 * Who may delete a diagram in a workspace, beside org admins and the
 * workspace owner, who always may: every author, the author who made the
 * diagram, or no one else.
 */
export const DELETE_RULES = ['authors', 'makers', 'owner'] as const;
export type DeleteRule = (typeof DELETE_RULES)[number];

export function deleteRule(ws: Pick<WorkspaceRow, 'settings'>): DeleteRule {
  const v = ws.settings['deleteDiagrams'];
  return DELETE_RULES.find((r) => r === v) ?? 'makers';
}

/** The workspace owner or an org admin: the people who set the workspace's rules. */
export function isWorkspaceOwner(p: Pick<Principal, 'userId' | 'admin'>, ws: Pick<WorkspaceRow, 'owner_user_id'>): boolean {
  return p.admin || ws.owner_user_id === p.userId;
}

/** Whether the principal may delete a diagram made by `createdBy` in a workspace it holds `ws.role` in. */
export function mayDeleteDocument(p: Pick<Principal, 'userId' | 'admin'>, ws: Pick<AccessibleWorkspace, 'role' | 'owner_user_id' | 'settings'>, createdBy: string | null): boolean {
  if (ws.role !== 'author') return false;
  if (isWorkspaceOwner(p, ws)) return true;
  const rule = deleteRule(ws);
  return rule === 'authors' || (rule === 'makers' && createdBy === p.userId);
}

/** Throws 403 unless the principal may delete the diagram. */
export function requireDelete(p: Principal, ws: AccessibleWorkspace, createdBy: string | null): void {
  if (mayDeleteDocument(p, ws, createdBy)) return;
  throw forbidden(deleteRule(ws) === 'owner' ? 'only the workspace owner and org admins may delete diagrams here' : 'only the person who made this diagram, the workspace owner, and org admins may delete it');
}

/** Whether the principal may make a team workspace: anyone signed in when TEAM_WORKSPACES is everyone; otherwise admins and the people an admin lets. */
export async function mayCreateTeamWorkspace(db: Db, policy: Config['TEAM_WORKSPACES'], p: Principal): Promise<boolean> {
  if (policy === 'everyone' || p.admin) return true;
  const row = await maybe<{ can_create_workspaces: boolean }>(db, 'select can_create_workspaces from users where id = $1 and disabled_at is null', [p.userId]);
  return row?.can_create_workspaces ?? false;
}

export function requireAdmin(p: Principal | undefined): Principal {
  if (!p) throw unauthorized();
  if (!p.admin) throw forbidden('org admin required');
  return p;
}

export function requireUser(p: Principal | undefined): Principal {
  if (!p) throw unauthorized();
  if (p.connector) throw forbidden('a connector may only read its settings and push');
  return p;
}

/**
 * Whose numbers a reader sees in a set of workspaces (VAN-3094): everyone's
 * in the workspaces where they hold an analytics grant (on the workspace,
 * or on a scope at or above its owner scope), and their own and their
 * reports' everywhere. An org admin or an org reader sees everyone's.
 */
export interface PersonReach {
  readonly everyone: boolean;
  /** The workspaces whose numbers by person open whole. */
  readonly workspaces: readonly string[];
  /** The people whose numbers open in every workspace: the reader and their reports. */
  readonly people: readonly string[];
}

/** Whether the reader sees everyone's numbers under a scope: an org admin or reader, or a holder of an analytics grant on it or a scope above it. */
export async function readsPeopleUnder(db: Db, p: Principal, scope: string): Promise<boolean> {
  if (readsEstate(p)) return true;
  const row = await maybe<{ x: number }>(
    db,
    `with recursive up(id, parent, n) as (
       select id, parent, 0 from scopes where org_id = $1 and id = $4
       union select s.id, s.parent, up.n + 1 from scopes s join up on s.id = up.parent where s.org_id = $1 and up.n < 50
     )
     select 1 as x from analytics_grants g join up on g.scope = up.id
      where g.org_id = $1 and ((g.subject_kind = 'user' and g.subject_id = $2) or (g.subject_kind = 'team' and g.subject_id = any($3::text[]))) limit 1`,
    [p.orgId, p.userId, [...p.teamIds], scope],
  );
  return row !== undefined;
}

/** Who a reader is, for whose numbers they see: a principal, or an item's caller. */
export interface Reader {
  readonly orgId: string;
  readonly userId: string;
  readonly teamIds: readonly string[];
  /** An org admin or an org reader. */
  readonly estate: boolean;
}

/** Whose numbers about people a reader sees anywhere (VAN-3094): every workspace their analytics grants cover, the scopes under a scope grant, and their own and their reports'. */
export interface PeopleReach {
  readonly estate: boolean;
  readonly people: readonly string[];
  readonly workspaces: readonly string[];
  readonly scopes: readonly string[];
}

export const readerOf = (p: Principal): Reader => ({ orgId: p.orgId, userId: p.userId, teamIds: p.teamIds, estate: readsEstate(p) });

export async function peopleReach(db: Db, r: Reader): Promise<PeopleReach> {
  const reports = await db.query<{ user_id: string }>('select user_id from person_managers where org_id = $1 and manager_id = $2', [r.orgId, r.userId]);
  const people = [r.userId, ...reports.map((x) => x.user_id)];
  if (r.estate) return { estate: true, people, workspaces: [], scopes: [] };
  const held = await db.query<{ workspace_id: string | null; scope: string | null }>(
    "select workspace_id, scope from analytics_grants where org_id = $1 and ((subject_kind = 'user' and subject_id = $2) or (subject_kind = 'team' and subject_id = any($3::text[])))",
    [r.orgId, r.userId, [...r.teamIds]],
  );
  const roots = held.flatMap((h) => (h.scope ? [h.scope] : []));
  const scopes = roots.length
    ? (await db.query<{ id: string }>('with recursive under(id) as (select id from scopes where org_id = $1 and id = any($2::text[]) union select s.id from scopes s join under u on s.parent = u.id where s.org_id = $1) select id from under', [r.orgId, roots])).map((x) => x.id)
    : [];
  const byScope = scopes.length ? (await db.query<{ id: string }>('select id from workspaces where org_id = $1 and scope = any($2::text[])', [r.orgId, scopes])).map((x) => x.id) : [];
  const workspaces = [...new Set([...held.flatMap((h) => (h.workspace_id ? [h.workspace_id] : [])), ...byScope])];
  return { estate: false, people, workspaces, scopes };
}

export async function personReach(db: Db, p: Principal, workspaces: readonly string[]): Promise<PersonReach> {
  const r = await peopleReach(db, readerOf(p));
  if (r.estate) return { everyone: true, workspaces: [...workspaces], people: [] };
  const covered = new Set(r.workspaces);
  const open = workspaces.filter((w) => covered.has(w));
  return { everyone: open.length === workspaces.length && workspaces.length > 0, workspaces: open, people: [...r.people] };
}
