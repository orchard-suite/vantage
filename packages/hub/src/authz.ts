/**
 * Authorization: a Platform admin reaches everything (VAN-2034); otherwise a workspace role
 * comes from ownership or a grant to the person, one of their teams, or
 * the organization. An org reader (VAN-3081) reaches every workspace but
 * other people's own spaces and areas (VAN-3203), as a viewer wherever their
 * own grants give them nothing more, so the role itself changes nothing.
 * What a person reaches and what is theirs differ only for Platform admins
 * and org readers: their library (home, search, lists) holds the workspaces
 * they own or were shared, and the Spaces panel lists the rest apart. An automation token reaches one workspace, a set, or every
 * workspace its maker is a member of, at its role, never past its maker
 * (VAN-2014). A triage run also reads, as a viewer, the spaces its
 * requests' askers may open (VAN-3189).
 * Numbers about a person (load, pace, time, and utilization by person) need
 * more than a workspace role (VAN-3094): they open to the person, their
 * manager, Platform admins, org readers, and holders of an analytics grant on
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
import { forbidden, HttpError, notFound, unauthorized } from './http.ts';
import { workspaceStatus } from './in-service.ts';
import { grants, people, spaces, type HeldGrant } from './shared/facts.ts';
import { shared } from './shared/held.ts';
import { heldSpacesOf } from './workspace-by-id.ts';
import { scopesUnder } from './scopes/repo.ts';
import { auditRow } from './audit.ts';
import { trackerName } from './tracking/mirrored.ts';
import { randomId } from './crypto.ts';
import { ownSpace } from './areas/area.ts';
import { can, overrides } from './roles.ts';

import { fenceWrite, markRead, marks } from './areas/mark.ts';
import { jobFence } from './jobs/fence.ts';
import { triageReads } from './jobs/triage.ts';

/** A person's own space, a team's, or an area inside either (VAN-2025, VAN-2033). */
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
  /** The space everything in it moved into, once its tracker was left (VAN-3209); its old addresses lead there. */
  readonly folded_into: string | null;
  /** The space this area belongs to: a person's own space, or a team's (VAN-2023, VAN-2033); null for every other workspace. */
  readonly area_of: string | null;
  /** An area's name in its space: Restricted for a person's own, else what it protects (VAN-2033); null for every other workspace. */
  readonly area_name: string | null;
  /** The one person who moves things out of a space's area (VAN-2033 point 7); null for every other workspace. */
  readonly steward_user_id: string | null;
}

export interface AccessibleWorkspace extends WorkspaceRow {
  /** The role it acts with: viewer for everyone while the workspace is locked. */
  readonly role: Role;
  /** The role its grants give it, lock or not: what its membership and settings answer to. */
  readonly granted: Role;
  /** Whether a tracker mirror writes it now (VAN-3076). */
  readonly mirror_live: boolean;
  /** A reader the workspace does not let in reads one document there: one a bundle of theirs holds (VAN-3049), or the help pages of a space they may file in (VAN-3155). */
  readonly through?: 'bundle' | 'help';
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
  if (lock === 'archived') return `${ws.slug} is archived: nothing in it changes until a System admin restores it from the Spaces room`;
  if (lock === 'mirror') {
    const moving = await maybe<{ slug: string | null }>(db, 'select s.slug from workspace_mirrors m join workspaces w on w.id = m.workspace_id left join workspaces s on s.id = w.sister_id where m.workspace_id = $1 and m.folding_at is not null', [ws.id]);
    if (moving) return `${ws.slug} is moving into ${moving.slug ?? 'its team’s space'}: nothing in it changes until the move ends`;
    const held = await heldSpacesOf(db, ws.id);
    const m = held ? held.mirrors.get(ws.id) : await maybe<{ tracker: string; site: string; project: string }>(db, 'select tracker, site, project from workspace_mirrors where workspace_id = $1', [ws.id]);
    return `${ws.slug} is a live mirror of ${m ? `${trackerName(m.tracker)} ${m.tracker === 'confluence' ? 'space' : 'project'} ${m.project} (${m.site})` : 'a tracker'}: only its connector writes it, until its owner cuts it over`;
  }
  return `${ws.slug} is read-only: its owner or a Platform admin turns that off in its settings`;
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

/** Whether the principal reaches every workspace in the organization: a Platform admin, or an org reader (VAN-3081, VAN-2034). */
export function readsEstate(p: Pick<Principal, 'system' | 'reader'>): boolean {
  return overrides(p) || p.reader === true;
}

/**
 * Every workspace the principal may open, with the strongest role it holds there: for a Platform
 * admin or an org reader, every workspace in the organization. Use it to decide access, never to fill a list.
 */
export async function accessibleWorkspaces(db: Db, p: Principal): Promise<AccessibleWorkspace[]> {
  return once(`workspaces:open\n${JSON.stringify(p)}`, WORKSPACE_TABLES, () => listWorkspaces(db, p, { reach: readsEstate(p), listing: false })).then((all) => [...all]);
}

/**
 * The workspaces the principal opens as a person without estate reach would: their own grants,
 * their teams', and the organization's (VAN-5008). For anyone but a Platform admin or an org reader it is
 * every workspace they may open. A list that blends many workspaces reads these (VAN-3132).
 */
export async function ownWorkspaces(db: Db, p: Principal): Promise<AccessibleWorkspace[]> {
  return once(`workspaces:own\n${JSON.stringify(p)}`, WORKSPACE_TABLES, () => listWorkspaces(db, p, { reach: false, listing: false })).then((all) => [...all]);
}

/**
 * The principal's own library: the workspaces they own or were shared, by name, team, or the
 * whole organization. The same for a Platform admin as for anyone; the rest is the admin console's.
 */
export async function memberWorkspaces(db: Db, p: Principal): Promise<AccessibleWorkspace[]> {
  return once(`workspaces:member\n${JSON.stringify(p)}`, WORKSPACE_TABLES, () => listWorkspaces(db, p, { reach: false, listing: true })).then((all) => [...all]);
}

/**
 * The spaces estate reach opens beyond the principal's own library (VAN-3203): every space a Platform admin
 * or an org reader may open that they own no grant in, but never another person's space or area, nor an area
 * that protects what it holds. Empty for anyone without estate reach. The Spaces panel lists these apart.
 */
export async function beyondWorkspaces(db: Db, p: Principal): Promise<AccessibleWorkspace[]> {
  if (!readsEstate(p)) return [];
  const [all, own] = await Promise.all([accessibleWorkspaces(db, p), memberWorkspaces(db, p)]);
  const mine = new Set(own.map((w) => w.id));
  return all.filter((w) => !mine.has(w.id) && !ownSpace(w) && !protects(w));
}

/** A job template's agent, which reaches the workspaces its template is installed in and holds its token's role there (VAN-3106). */
export const installsReach = (p: Principal): boolean => p.token?.kind === 'automation' && p.token.scope.reach === 'installs';

/** The restricted workspaces each call has read on purpose, so its audit row is written once a call. */
const audited = new WeakMap<Principal, Set<string>>();

/** Keeps a Platform admin's explicit read of a restricted workspace in the audit log (VAN-2023). Its owner is not told. */
async function auditRestricted(db: Db, p: Principal, ws: WorkspaceRow): Promise<void> {
  const seen = audited.get(p) ?? new Set<string>();
  if (seen.has(ws.id)) return;
  audited.set(p, seen.add(ws.id));
  await auditRow(db, { orgId: p.orgId, who: p.userId, what: 'restricted.read', surface: p.surface, target: `workspace:${ws.id}`, details: { slug: ws.slug, via: p.via, ...(ws.owner_user_id ? { about: ws.owner_user_id } : {}) } });
}

/** The tables a list of workspaces reads. */
const WORKSPACE_TABLES = ['workspaces', 'grants', 'workspace_mirrors'];

/**
 * Every live workspace in the person's organization with the rank their own grants give there:
 * 2 author, 1 viewer, 0 none. Worked out once a request from the spaces and grants the process
 * holds (VAN-3123 point 4); both lists of workspaces are cut from it.
 */
function rankedWorkspaces(db: Db, p: Principal): Promise<readonly (WorkspaceRow & { rank: number; mirror_live: boolean })[]> {
  const teams = [...p.teamIds].sort();
  // A workspace out of service is out of reach for everyone, Platform admins too (VAN-3077); the admin console reads it by slug.
  return once(`workspaces:ranked\n${p.orgId}\n${p.userId}\n${teams.join(',')}`, WORKSPACE_TABLES, async () => {
    const [held, granted] = await Promise.all([spaces(db, p.orgId), grants(db, p.orgId)]);
    const mine = new Set(teams);
    const reaches = (g: HeldGrant, w: WorkspaceRow): boolean => (g.subject_kind === 'org' && g.subject_id === w.org_id) || (g.subject_kind === 'user' && g.subject_id === p.userId) || (g.subject_kind === 'team' && mine.has(g.subject_id));
    return held.rows
      .filter((w) => workspaceStatus(w) === 'active')
      .map((w) => {
        let rank = w.owner_user_id === p.userId ? 2 : 0;
        for (const g of granted.get(w.id) ?? []) if (reaches(g, w)) rank = Math.max(rank, g.role === 'author' ? 2 : 1);
        return { ...w, rank, mirror_live: held.mirrored.has(w.id) };
      });
  });
}

/** Whether a workspace is an area that protects what it holds: a person's own, or a space's Legal or Security (VAN-2025, VAN-2033). */
export const protects = (ws: Pick<WorkspaceRow, 'area_of' | 'level'>): boolean => ws.area_of !== null && ws.level === RESTRICTED;

/** The one space a rule's acts reach (VAN-3176): its kind's, as an author, and as a viewer while the space is locked. */
async function ruleSpace(db: Db, workspaceId: string): Promise<AccessibleWorkspace[]> {
  const w = await maybe<WorkspaceRow & { mirror_live: boolean }>(db, 'select w.*, exists (select 1 from workspace_mirrors m where m.workspace_id = w.id and m.live) as mirror_live from workspaces w where w.id = $1 and w.disabled_at is null', [workspaceId]);
  return w ? [{ ...w, granted: 'author', role: workspaceLock(w) ? 'viewer' : 'author' }] : [];
}

async function listWorkspaces(db: Db, p: Principal, opts: { reach: boolean; listing: boolean }): Promise<AccessibleWorkspace[]> {
  if (p.connector) return [];
  if (p.rule) return ruleSpace(db, p.rule.workspaceId);
  // Reaching every workspace keeps rank 0 ones, which an org reader opens as a viewer.
  const keepAll = opts.reach || installsReach(p);
  const rows = (await rankedWorkspaces(db, p)).filter((r) => keepAll || Number(r.rank) > 0);
  // A triage run reads the spaces its requests' askers may open, as a viewer (VAN-3189).
  const reads = installsReach(p) ? new Set(await triageReads(db, p)) : undefined;
  const out: AccessibleWorkspace[] = [];
  for (const { rank, ...r } of rows) {
    if (p.token?.kind === 'automation' && !scopeReaches(p.token.scope, r.id)) {
      if (reads?.has(r.id)) out.push({ ...r, granted: 'viewer', role: 'viewer' });
      continue;
    }
    // An org reader reads every space but other people's own (VAN-3203): a person's space and areas open to them only by a grant.
    if (Number(rank) === 0 && ownSpace(r) && !overrides(p) && !p.ownSpaces && !installsReach(p)) continue;
    // An agent finds an area that protects only by its name, never in a list or a search, so every read of it marks its run (VAN-2023, VAN-2033).
    if (protects(r) && opts.listing && marks(p)) continue;
    // A Platform admin who views the hub as its person never sees an area that protects (VAN-2023).
    if (protects(r) && p.viewAs) continue;
    // A restricted workspace opens only to its own people (VAN-2023, VAN-2025): estate reach and a job's own agent leave it out, unless a Platform admin asks for it on purpose or opened it (VAN-2039), and then only to read.
    if (r.level === RESTRICTED && Number(rank) === 0) {
      // An area the admin opened from the Control room was logged when it opened (VAN-2039).
      const opened = p.opened?.includes(r.id) === true;
      if (!p.restrictedRead && !opened) continue;
      if (!opened) await auditRestricted(db, p, r);
      out.push({ ...r, granted: 'viewer', role: 'viewer' });
      continue;
    }
    // A Platform admin holds author everywhere, also in a workspace that shares only viewer with them; a job's install is its template agent's grant (VAN-3106).
    const granted = cap(Number(rank) >= 2 || overrides(p) || installsReach(p) ? 'author' : 'viewer', p);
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
  return (await spaces(db, orgId)).bySlug.get(slug);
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
  /** What the caller keeps carries its run's mark with it, as a journal turn keeps its run's areas (VAN-2025): the mark rides on the words and is read where they are read, so it does not fence where they are kept. */
  readonly carried?: boolean;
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
  const all = await accessibleWorkspaces(db, p);
  const ws = all.find((w) => w.id === row.id);
  if (!ws) {
    const into = row.disabled_at && row.folded_into ? all.find((w) => w.id === row.folded_into) : undefined;
    if (into) throw new HttpError(410, `${row.slug} moved into ${into.slug}: everything it held is there, and it is archived. Name ${into.slug} instead`, { from: row.slug, moved: into.slug, exists: true });
    throw await closedAnswer(db, row.id, `space ${row.slug}`, p, { space: true });
  }
  return fenced(db, p, await checked(db, ws, role, o), role, o);
}

/** Whether the caller may change what the workspace holds, for a page that offers the change. */
export async function mayWrite(ctx: { readonly db: Db }, p: Principal, slug: string): Promise<boolean> {
  return (await accessibleWorkspaces(ctx.db, p)).some((w) => w.slug === slug && w.role !== 'viewer');
}

/** Like requireWorkspace, for a workspace the caller reached through a document id. */
export async function requireWorkspaceById(db: Db, p: Principal, workspaceId: string, role: Role, o: RoleCheck = {}): Promise<AccessibleWorkspace> {
  const all = await accessibleWorkspaces(db, p);
  const ws = all.find((w) => w.id === workspaceId);
  if (!ws) throw await closedAnswer(db, workspaceId, 'the space', p);
  return fenced(db, p, await checked(db, ws, role, o), role, o);
}

/** An agent run that reads or writes an area that protects is marked, and a marked run writes only in the areas it touched and its person's own (VAN-2023, VAN-2025). A fenced job's run writes only in its person's own spaces (VAN-2024). */
async function fenced(db: Db, p: Principal, ws: AccessibleWorkspace, role: Role, o: RoleCheck): Promise<AccessibleWorkspace> {
  if (role !== 'viewer') {
    if (!o.leaving && !o.carried) await fenceWrite(db, p, ws);
    await jobFence(db, p, ws);
  }
  await markRead(db, p, ws);
  return ws;
}

/**
 * Who may delete a diagram in a workspace, beside Platform admins and the
 * workspace owner, who always may: every author, the author who made the
 * diagram, or no one else.
 */
export const DELETE_RULES = ['authors', 'makers', 'owner'] as const;
export type DeleteRule = (typeof DELETE_RULES)[number];

export function deleteRule(ws: Pick<WorkspaceRow, 'settings'>): DeleteRule {
  const v = ws.settings['deleteDiagrams'];
  return DELETE_RULES.find((r) => r === v) ?? 'makers';
}

/** The workspace owner or a Platform admin: the people who set the workspace's rules. */
export function isWorkspaceOwner(p: Pick<Principal, 'userId' | 'system'>, ws: Pick<WorkspaceRow, 'owner_user_id'>): boolean {
  return overrides(p) || ws.owner_user_id === p.userId;
}

/** Whether the principal may delete a diagram made by `createdBy` in a workspace it holds `ws.role` in. */
export function mayDeleteDocument(p: Pick<Principal, 'userId' | 'system'>, ws: Pick<AccessibleWorkspace, 'role' | 'owner_user_id' | 'settings'>, createdBy: string | null): boolean {
  if (ws.role !== 'author') return false;
  if (isWorkspaceOwner(p, ws)) return true;
  const rule = deleteRule(ws);
  return rule === 'authors' || (rule === 'makers' && createdBy === p.userId);
}

/** Throws 403 unless the principal may delete the diagram. */
export function requireDelete(p: Principal, ws: AccessibleWorkspace, createdBy: string | null): void {
  if (mayDeleteDocument(p, ws, createdBy)) return;
  throw forbidden(deleteRule(ws) === 'owner' ? 'only the space owner and Platform admins may delete diagrams here' : 'only the person who made this diagram, the space owner, and Platform admins may delete it');
}

/** Whether the principal may make a team workspace: anyone signed in when TEAM_WORKSPACES is everyone; otherwise whoever acts in the Workspaces room and the people they let. */
export async function mayCreateTeamWorkspace(db: Db, policy: Config['TEAM_WORKSPACES'], p: Principal): Promise<boolean> {
  if (policy === 'everyone' || can(p, 'workspaces', 'act')) return true;
  const u = (await people(db, p.orgId)).byId.get(p.userId);
  return !!u && !u.disabled && u.makesSpaces;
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
 * reports' everywhere. A Platform admin or an org reader sees everyone's.
 */
export interface PersonReach {
  readonly everyone: boolean;
  /** The workspaces whose numbers by person open whole. */
  readonly workspaces: readonly string[];
  /** The people whose numbers open in every workspace: the reader and their reports. */
  readonly people: readonly string[];
}

/** Whether the reader sees everyone's numbers under a scope: a Platform admin or an org reader, or a holder of an analytics grant on it or a scope above it. */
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
  /** A Platform admin or an org reader. */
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

/** The people a person manages, held by the process under the organization's `reach` number (VAN-3123 point 4): whether they manage anyone and whose numbers they see both come from it. */
export function reportsOf(db: Db, orgId: string, userId: string): Promise<string[]> {
  return shared(db, orgId, ['reach'], `reports\n${userId}`, async () => (await db.query<{ user_id: string }>('select user_id from person_managers where org_id = $1 and manager_id = $2', [orgId, userId])).map((x) => x.user_id));
}

export async function peopleReach(db: Db, r: Reader): Promise<PeopleReach> {
  const people = [r.userId, ...(await reportsOf(db, r.orgId, r.userId))];
  if (r.estate) return { estate: true, people, workspaces: [], scopes: [] };
  // Held under the number the grants move (VAN-3123 point 4), as who a person manages is.
  const held = await shared(db, r.orgId, ['reach'], `number grants\n${r.userId}\n${[...r.teamIds].sort().join(' ')}`, () =>
    db.query<{ workspace_id: string | null; scope: string | null }>(
      "select workspace_id, scope from analytics_grants where org_id = $1 and ((subject_kind = 'user' and subject_id = $2) or (subject_kind = 'team' and subject_id = any($3::text[])))",
      [r.orgId, r.userId, [...r.teamIds]],
    ),
  );
  const roots = held.flatMap((h) => (h.scope ? [h.scope] : []));
  const scopes = roots.length
    ? await scopesUnder(db, r.orgId, roots)
    : [];
  const inTree = new Set(scopes);
  const byScope = scopes.length ? (await spaces(db, r.orgId)).rows.filter((w) => w.scope !== null && inTree.has(w.scope)).map((w) => w.id) : [];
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
