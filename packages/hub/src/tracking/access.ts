/**
 * Who sees an item (VAN-2008): the people its workspace lets
 * in, and the people it names. A person's manager also reads the goals
 * in that person's personal workspace, and nothing else there, read only
 * (VAN-3108). An automation token sees only inside the
 * workspaces its scope covers, so an item that names its maker elsewhere is
 * out of its reach (VAN-2014). Two read past that: a showcase job's
 * run reads the direct pieces of the item it is for (VAN-3143), and a
 * triage run reads the spaces its requests' askers may open (VAN-3189). Every read path goes through here: one item
 * by its key, and the condition a list puts in its own query, so a page of
 * twenty rows is twenty the caller may see.
 *
 * A request has a second door (VAN-3155). Its asker, whom it asks, its
 * watchers, and while it is open everyone who may file in its space read
 * its public view and nothing more. `findItem` and `visibleWhere` never
 * open it to them: only a way out that hands out the public view asks
 * through `findReadable` and `publicWhere`, so one that forgets refuses.
 *
 * A space's stakeholder reads two things there through that same door
 * (VAN-3155 point 13): its open requests, and its roadmap items. They are
 * never given a role, so everything else of the space stays closed to
 * them, and a write that is not theirs is refused with the standing named.
 */
import { isAsker } from './asker-shape.ts';
import { JOB_ACTS, type JobAct } from '@vantage/model';
import { once } from '../load/loader.ts';
import { bundledItem } from '../bundles/items.ts';
import type { AppContext } from '../context.ts';
import { isAgent, type Principal, type Role, type TokenScope } from '../auth/principal.ts';
import { accessibleWorkspaces, installsReach, ownWorkspaces, readsEstate, reportsOf, workspaceLock } from '../authz.ts';
import { lockedItemText } from './mirrored.ts';
import { maybe } from '../db/db.ts';
import { itemByKeyRead } from './keys.ts';
import { HttpError, forbidden } from '../http.ts';
import { kindById, kindNamed, rootOf, type KindRow } from './kinds.ts';
import { stateByKeyRead, stateRead } from './state-read.ts';
import { appKindIds, appOf } from './apps.ts';
import type { ItemState } from './state.ts';
import { discardedLine } from './discarded.ts';
import { fencing } from './fence.ts';
import { worksBy, type Caller, type Members } from './gate.ts';
import { boundAgent, covering, type Standing } from './standing.ts';
import { stepsOf } from './lanes.ts';
import { isLead } from '../leads.ts';
import { inService, openToNamed } from '../in-service.ts';
import { holds, levelOf } from '../scopes/level.ts';
import { PIECES } from './showcase-rules.ts';
import { isOwner, stewardsOf } from './owner.ts';
import { scopesUnder } from '../scopes/repo.ts';
import { heldSpacesOf } from '../workspace-by-id.ts';
import { teams } from '../shared/facts.ts';
import { shared } from '../shared/held.ts';
import { stakeholderText } from '../filers.ts';
import { stakedSpacesSql, stakeholderSql } from './sql-rules.ts';
import { desksOf, works } from '../service-desk/roster.ts';

/** `VAN-12`, the hub's key. */
export const ITEM_KEY = /^([A-Z][A-Z0-9]{1,11})-(\d{1,9})$/;
/** `VAN:forms/1842`, a kind's prefix and the owner's own key. */
export const OWNER_KEY = /^([A-Z][A-Z0-9]{1,11}|[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*):(.{1,200})$/;

export interface Reach {
  /** The workspaces the caller may open, with the role they hold there. */
  readonly roles: ReadonlyMap<string, Role>;
  readonly userId: string;
  readonly teamIds: readonly string[];
  /** For a module's app: the kinds it works, which it reads whole, and nothing else. */
  readonly appKinds?: readonly string[];
  /** For an automation token: the workspaces its scope covers (VAN-2014). It sees no item outside them, even one that names its maker. Absent for a person. */
  readonly within?: readonly string[];
  /** The caller manages someone (VAN-3108): they read the goals in each direct report's personal workspace. */
  readonly manages?: true;
  /** The scopes the caller stewards and every scope under them (VAN-5066): they read the goals in each one's workspaces, short of a restricted one. */
  readonly stewards?: readonly string[];
  /** The spaces whose service desk the caller works or runs (VAN-5108): they read and work each one's requests whole, and nothing else there. */
  readonly desks?: readonly string[];
  /** For a showcase job's run (VAN-3143): the direct pieces of the one item it is for that live outside its workspace, which it reads and never changes. */
  readonly pieces?: readonly string[];
  /**
   * For a Platform admin or org reader: the reach of a person without it, which a read that blends
   * many workspaces uses (VAN-3132). Estate reach opens a place the read names, and never fills
   * a person's own work, Orchestrate, Desk, or Floor with every workspace there is.
   */
  readonly own?: Reach;
}

/** The reach a read that names no place uses: a person's own, without estate reach (VAN-3132). */
export const blended = (r: Reach): Reach => r.own ?? r;

/** The items (aliased `i`) a manager reads as one (VAN-3108): goals in a direct report's personal workspace, while it is in service. `user` is the parameter that holds the caller's id. */
const managedSql = (user: string): string =>
  `(exists (select 1 from workspaces mw join person_managers pm on pm.org_id = mw.org_id and pm.user_id = mw.owner_user_id where mw.id = i.workspace_id and mw.kind = 'personal' and pm.manager_id = ${user}) and exists (select 1 from item_kinds mk where mk.id = i.kind_id and mk.root = 'goal') and ${inService('i.workspace_id')})`;

/**
 * The goals (aliased `i`) a steward reads as one (VAN-5066): a goal whose
 * scope, or its workspace's, is a scope the caller stewards or one under
 * it, in a workspace in service that is not restricted. `scopes` is the
 * parameter that holds those scopes, the ones under included.
 */
const stewardedSql = (scopes: string): string =>
  `(exists (select 1 from item_kinds sk where sk.id = i.kind_id and sk.root = 'goal') and exists (select 1 from workspaces sw where sw.id = i.workspace_id and coalesce(sw.level, 'internal') <> 'restricted' and coalesce(i.scope, sw.scope) = any(${scopes}::text[])) and ${inService('i.workspace_id')})`;

/** The requests (aliased `i`) a desk's people read and work (VAN-5108): every one in a space whose desk they stand on. `spaces` is the parameter that holds those spaces, each in service. */
const deskedSql = (spaces: string): string => `(i.workspace_id = any(${spaces}::text[]) and exists (select 1 from item_kinds dk where dk.id = i.kind_id and dk.root = 'request'))`;

/** The scopes a person stewards, with every scope under each; an automation token or an app stewards none. */
async function stewardedBy(ctx: AppContext, p: Principal): Promise<string[]> {
  if (p.token?.kind === 'automation' || p.module || p.rule || p.connector) return [];
  return once(`stewards\n${p.orgId}\n${p.userId}`, ['scopes', 'person_addresses', 'teams'], async () => {
    const led = [...(await stewardsOf(ctx.db, p.orgId))].filter(([, o]) => isOwner(o, p)).map(([id]) => id);
    if (!led.length) return [];
    // The tree is walked once a request, so a read of many goals matches each against a list.
    return scopesUnder(ctx.db, p.orgId, led);
  });
}

/** Whether a person manages anyone the catalog names (VAN-3094); an automation token or an app reads as no manager. */
async function managesAnyone(ctx: AppContext, p: Principal): Promise<boolean> {
  if (p.token?.kind === 'automation' || p.module || p.rule || p.connector) return false;
  return (await reportsOf(ctx.db, p.orgId, p.userId)).length > 0;
}

/** The workspaces an automation token's scope covers: the ones it names, or every one its maker opens (at the estate's reach, every workspace). */
function covered(scope: TokenScope, open: readonly string[]): readonly string[] {
  if (scope.reach) return open;
  return scope.workspaceIds ?? (scope.workspaceId ? [scope.workspaceId] : []);
}

/**
 * The pieces a showcase job's run reads outside its install's workspace
 * (VAN-3143): the direct pieces of the one item the run is for, each in a
 * workspace in service at that item's workspace's level or lower. The run
 * names its item in its fire, whether the hub started it or a person did
 * by hand, and the item lives in the one workspace the run's token covers.
 */
async function showcasePieces(ctx: AppContext, p: Principal, within: readonly string[]): Promise<string[]> {
  if (!p.run || !installsReach(p)) return [];
  const fire = await maybe<{ item: string | null; workspace_id: string; level: string | null }>(
    ctx.db,
    `select coalesce(f.cause -> 'showcase' ->> 'item', f.cause ->> 'item') as item, j.workspace_id, w.level
       from job_fires f join job_installs j on j.id = f.install_id and j.removed_at is null and j.trigger ->> 'on' = 'showcase' join workspaces w on w.id = j.workspace_id
      where f.org_id = $1 and f.run = $2 and j.workspace_id = any($3::text[])`,
    [p.orgId, p.run, [...within]],
  );
  const id = fire?.item ? await itemIdOf(ctx, p.orgId, fire.item) : undefined;
  if (!fire || !id) return [];
  const rows = await ctx.db.query<{ id: string; level: string | null }>(
    `select distinct c.id, w.level from items fi join ${PIECES} ip on ip.item_id = fi.id join items c on c.id = ip.piece_id join workspaces w on w.id = c.workspace_id
      where fi.id = $1 and fi.workspace_id = $2 and c.workspace_id <> $2 and ${inService('c.workspace_id')}`,
    [id, fire.workspace_id],
  );
  return rows.filter((r) => holds(levelOf(fire.level), levelOf(r.level))).map((r) => r.id);
}

export async function reachOf(ctx: AppContext, p: Principal): Promise<Reach> {
  if (p.module) {
    const app = await appOf(ctx.db, p.orgId, p.module.clientId);
    const works = app ? await appKindIds(ctx.db, app) : [];
    const kinds = works.length ? (await ctx.db.query<{ id: string }>(`select id from item_kinds where id = any($1::text[]) and ${inService('item_kinds.workspace_id')}`, [works])).map((r) => r.id) : [];
    return { roles: new Map(), userId: p.userId, teamIds: [], appKinds: kinds };
  }
  const ws = await accessibleWorkspaces(ctx.db, p);
  const roles = new Map(ws.map((w) => [w.id, w.role]));
  const within = p.token?.kind === 'automation' ? covered(p.token.scope, [...roles.keys()]) : undefined;
  const manages = !within && (await managesAnyone(ctx, p));
  const [stewards, stands] = within ? [[], []] : await Promise.all([stewardedBy(ctx, p), desksOf(ctx.db, p)]);
  const desks = stands.filter(works).map((d) => d.id);
  const pieces = within ? await showcasePieces(ctx, p, within) : [];
  const base = { userId: p.userId, teamIds: p.teamIds, ...(within ? { within } : {}), ...(manages ? { manages: true as const } : {}), ...(stewards.length ? { stewards } : {}), ...(desks.length ? { desks } : {}), ...(pieces.length ? { pieces } : {}) };
  // A token's scope already bounds what it reads; a person reading the estate keeps their own reach beside it.
  const own = readsEstate(p) && !within ? { ...base, roles: new Map((await ownWorkspaces(ctx.db, p)).map((w) => [w.id, w.role])) } : undefined;
  return { ...base, roles, ...(own ? { own } : {}) };
}

/**
 * The condition a list of items (aliased `i`) adds to its query so it holds
 * only items the caller may see. `next` is the number of the first
 * parameter it uses; it answers the SQL and the parameters to append.
 */
export function visibleWhere(r: Reach, next: number): { sql: string; params: unknown[] } {
  if (r.appKinds) return { sql: `i.kind_id = any($${next}::text[])`, params: [[...r.appKinds]] };
  // Being named reaches an item only while its workspace is in service (VAN-3077).
  const named = `(exists (select 1 from item_named n where n.item_id = i.id and n.reads = 'whole' and ((n.subject_kind = 'user' and n.subject_id = $${next + 1}) or (n.subject_kind = 'team' and n.subject_id = any($${next + 2}::text[])))) and ${openToNamed('i.workspace_id')})`;
  const params: unknown[] = [[...r.roles.keys()], r.userId, [...r.teamIds]];
  if (!r.within) {
    const more: unknown[] = [];
    const at = (list: readonly string[]): string => `$${next + 2 + more.push([...list])}`;
    const led = r.stewards ? ` or ${stewardedSql(at(r.stewards))}` : '';
    const desked = r.desks ? ` or ${deskedSql(at(r.desks))}` : '';
    return { sql: `(i.workspace_id = any($${next}::text[]) or ${named}${r.manages ? ` or ${managedSql(`$${next + 1}`)}` : ''}${led}${desked})`, params: [...params, ...more] };
  }
  const scoped = `i.workspace_id = any($${next}::text[]) or (i.workspace_id = any($${next + 3}::text[]) and ${named})`;
  if (!r.pieces?.length) return { sql: `(${scoped})`, params: [...params, [...r.within]] };
  return { sql: `(${scoped} or i.id = any($${next + 4}::text[]))`, params: [...params, [...r.within], [...r.pieces]] };
}

/** Who a person files as, in SQL over a `filers` row `f`: the organization, themselves, or a team of theirs. `user` and `teams` name the parameters that hold them. */
const filesAs = (org: string, user: string, teams: string): string => `((f.subject_kind = 'org' and f.subject_id = ${org}) or (f.subject_kind = 'user' and f.subject_id = ${user}) or (f.subject_kind = 'team' and f.subject_id = any(${teams}::text[])))`;

/** The `item_named` rows (aliased `n`) that open the public view of a request in `workspace` to a caller; `open` takes in the requests open to everyone who may file there, its stakeholders among them. */
const publicNames = (org: string, workspace: string, user: string, teams: string, open: boolean): string =>
  `(n.reads = 'public' and ((n.subject_kind = 'user' and n.subject_id = ${user}) or (n.subject_kind = 'team' and n.subject_id = any(${teams}::text[]))${open ? ` or (n.subject_kind = 'filers' and exists (select 1 from filers f where f.workspace_id = ${workspace} and ${filesAs(org, user, teams)}))` : ''}${open ? ` or (n.subject_kind = 'filers' and ${workspace} = any(${stakedSpacesSql(user, teams)}))` : ''}))`;

/** The roadmap items (aliased `i`) whose public view a stakeholder of their space reads (VAN-3155 point 13): every one, in any state, while the space opens to whom it names. */
const stakedSql = (user: string, teams: string): string => `(i.workspace_id = any(${stakedSpacesSql(user, teams)}) and exists (select 1 from item_kinds rk where rk.id = i.kind_id and rk.root = 'roadmap-item') and ${openToNamed('i.workspace_id')})`;

/**
 * The condition of an item (aliased `i`) whose public view the caller
 * reads: a request that names them, and, with `open`, a request open where
 * they file and a roadmap item where they are a stakeholder. A list adds it beside `visibleWhere` only when it shows such a row as its
 * public view says. An app and an automation token file for others, so an
 * open request opens nothing to them.
 */
export function publicWhere(r: Reach, next: number, open: boolean): { sql: string; params: unknown[] } {
  if (r.appKinds) return { sql: 'false', params: [] };
  const named = `(exists (select 1 from item_named n where n.item_id = i.id and ${publicNames('i.org_id', 'i.workspace_id', `$${next}`, `$${next + 1}`, open && !r.within)}) and ${openToNamed('i.workspace_id')})`;
  const params: unknown[] = [r.userId, [...r.teamIds]];
  return r.within ? { sql: `(i.workspace_id = any($${next + 2}::text[]) and ${named})`, params: [...params, [...r.within]] } : { sql: open ? `(${named} or ${stakedSql(`$${next}`, `$${next + 1}`)})` : named, params };
}

/** For an automation token, the condition that keeps a list of items (aliased `i`) inside the workspaces its scope covers; for anyone else, none. */
export function withinWhere(r: Reach, next: number): { sql: string; params: unknown[] } {
  if (!r.within) return { sql: 'true', params: [] };
  return { sql: `i.workspace_id = any($${next}::text[])`, params: [[...r.within]] };
}

export interface Found {
  readonly item: ItemState;
  readonly kind: KindRow;
  readonly caller: Caller;
  /** The caller is the module app that works this item's kind. */
  readonly app?: true;
  /** Why the item's workspace takes no change now (VAN-3076): a live mirror, or its owner made it read-only. */
  readonly locked?: string;
  /** The caller reads it only as its owner's manager (VAN-3108): read only. */
  readonly managed?: true;
  /** The caller reads it only through a bundle's query (VAN-3049): read only. */
  readonly bundled?: true;
  /** The caller reads its public view alone (VAN-3155): what they are shown comes from public-view.ts, and nothing else of it. */
  readonly publicly?: true;
}

const missing = (ref: string): HttpError => new HttpError(404, `no item ${ref} that you may see; vantage_outline <space>/work/<kind> lists a kind's items`);

/** Items by key, as ids in the order named, each one the reader may read, and none twice. */
export async function findItems(ctx: AppContext, p: Principal, refs: readonly string[]): Promise<string[]> {
  const reach = await reachOf(ctx, p);
  const ids: string[] = [];
  for (const ref of refs) {
    const id = (await findItem(ctx, p, ref, reach)).item.id;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * The item a key names, as the caller may see it. An item they may not see
 * is answered exactly as one that does not exist; a discarded one they may
 * see answers its one line (410), unless the caller asks for it as
 * discarded, to restore it (VAN-3109).
 */
export async function findItem(ctx: AppContext, p: Principal, ref: string, r?: Reach, discarded?: 'discarded'): Promise<Found> {
  return whole(await foundItem(ctx, p, ref, await itemOf(ctx, p.orgId, ref.trim()), r ?? (await reachOf(ctx, p)), discarded));
}

/** As `findItem`, and also for a request or a roadmap item whose public view alone the caller reads, marked `publicly` (VAN-3155). A caller of this hands such a reader only what public-view.ts makes. */
export async function findReadable(ctx: AppContext, p: Principal, ref: string, r?: Reach): Promise<Found> {
  return foundItem(ctx, p, ref, await itemOf(ctx, p.orgId, ref.trim()), r ?? (await reachOf(ctx, p)));
}

/** As `findReadable`, for an item known by its id. */
export const findReadableById = async (ctx: AppContext, p: Principal, id: string): Promise<Found> => foundItem(ctx, p, id, await stateRead(ctx.db, id), await reachOf(ctx, p));

/** The item, for a caller who reads it whole; a reader of its public view is told so. */
function whole(f: Found): Found {
  if (f.caller.stakes) throw forbidden(stakeholderText(f.caller.stakes));
  if (f.publicly) throw forbidden(`you read the public view of ${f.item.key} (guide#who-reads-a-request), and this is for the people who read it whole: its space's members, its owner, and its holders`);
  return f;
}

/** As `findItem`, for an item known by its id: what another item's link names. */
export const findItemById = async (ctx: AppContext, p: Principal, id: string): Promise<Found> => whole(await foundItem(ctx, p, id, await stateRead(ctx.db, id), await reachOf(ctx, p)));

async function foundItem(ctx: AppContext, p: Principal, ref: string, item: ItemState | undefined, reach: Reach, discarded?: 'discarded'): Promise<Found> {
  if (!item || item.orgId !== p.orgId) throw missing(ref);
  // A desk's people work its requests as the space's authors do, and open nothing else of it (VAN-5108).
  const desk = reach.desks?.includes(item.workspaceId) === true && rootOf((await kindById(ctx.db, item.kindId))?.definition ?? {}) === 'request';
  const role = desk ? 'author' : reach.roles.get(item.workspaceId);
  const app = reach.appKinds?.includes(item.kindId) === true;
  if (reach.appKinds && !app) throw missing(ref);
  const named = !app && !role && (await isNamed(ctx, item, reach));
  const publicly = !app && !role && !named && (await readsPublic(ctx, item, reach));
  const managed = !app && !role && !named && !publicly && (await isManaged(ctx, item, reach));
  // A bundle the reader reads may share it through a query, read only (VAN-3049).
  const bundled = !app && !role && !named && !publicly && !managed && !reach.within && (await bundledItem(ctx, p, item));
  // A showcase job's run reads the pieces of the item it is for, read only (VAN-3143).
  const pieced = !app && !role && !named && !publicly && !managed && !bundled && reach.pieces?.includes(item.id) === true;
  if (!app && !role && !named && !publicly && !managed && !bundled && !pieced) throw missing(ref);
  if (item.discarded && !discarded) throw new HttpError(410, publicly ? `${item.key} was discarded${rootOf((await kindById(ctx.db, item.kindId))?.definition ?? {}) === 'request' ? '; whoever asked may file it again' : ''}` : await discardedLine(ctx.db, item.key, item.discarded));
  const kind = await kindById(ctx.db, item.kindId);
  if (!kind) throw missing(ref);
  // A background run may work what a standing delegation in force gives it, as the queue offers it (VAN-2010, VAN-2020).
  const bound = app ? undefined : boundAgent(p);
  const covers = bound ? await covering(ctx.db, bound, item) : [];
  const standing = covers[0]?.id;
  // Under a delegation its owner granted, the agent holds the owner's role on the item whoever runs it, and the policy judges each act (VAN-2010, VAN-3071).
  const forOwner = await grantedByOwner(ctx, item, covers);
  // A workspace may turn self approval off (VAN-2031).
  // A move or state a job must be installed for is open only where one is installed and on (VAN-3134).
  // Who does each step there: a move marked with a step takes the gates its level asks for (VAN-3135).
  const ws = await itemSpace(ctx, item.workspaceId);
  const selfOff = ws?.on === false;
  const jobs = ws?.jobs ?? [];
  const steps = await stepsOf(ctx.db, item);
  // A token holds its role and no more, never a right its maker holds as a person (VAN-2014).
  const lead = ws && p.token?.kind !== 'automation' && kind.definition.moves.some((m) => m.who?.includes('lead')) && (await isLead(ctx.db, p, ws));
  const locked = ws && workspaceLock(ws) !== undefined && p.mirror?.workspaceId !== ws.id ? await lockedItemText(ctx.db, ws, item) : undefined;
  const fenced = await fencing(ctx.db, p, item);
  const stakes = publicly && !reach.within ? await stakesIn(ctx, item.workspaceId, p.userId) : undefined;
  return { item, kind, caller: { userId: p.userId, teamIds: p.teamIds, ...(stakes ? { stakes } : {}), ...(fenced ? { fenced } : {}), ...(readsEstate(p) ? { estate: true as const } : {}), role: role ?? (managed || bundled || pieced ? 'viewer' : undefined), agent: isAgent(p), ...(p.rule ? { rule: true as const } : {}), ...(p.agent ? { agentId: p.agent.id } : {}), ...(selfOff ? { selfApproveOff: true as const } : {}), ...(p.background ? { background: true as const } : {}), ...(standing ? { standing } : {}), ...(forOwner ? { forOwner } : {}), ...(lead ? { lead: true as const } : {}), ...(p.token?.kind === 'automation' ? { automation: true as const } : {}), ...(installsReach(p) ? { job: true as const } : {}), ...(jobs.length ? { jobs } : {}), ...(steps ? { steps } : {}) }, ...(app ? { app: true as const } : {}), ...(locked ? { locked } : {}), ...(managed ? { managed: true as const } : {}), ...(bundled ? { bundled: true as const } : {}), ...(publicly ? { publicly: true as const } : {}) };
}

type ItemSpace = { on: boolean | null; id: string; slug: string; owner_user_id: string | null; read_only: boolean; disabled_at: Date | null; mirror_live: boolean; jobs: JobAct[] | null };

/** What an item's space says of the moves on it: its own settings and lock from the held spaces (VAN-3123 point 4), and the jobs installed and on there. */
async function itemSpace(ctx: AppContext, workspaceId: string): Promise<ItemSpace | undefined> {
  const held = await heldSpacesOf(ctx.db, workspaceId);
  const w = held?.byId.get(workspaceId);
  if (!held || !w) {
    return once(`item-space\n${workspaceId}`, ['workspaces', 'workspace_mirrors', 'job_installs'], () => maybe<ItemSpace>(ctx.db, "select (settings->'approvals'->>'self_approve')::boolean as on, id, slug, owner_user_id, read_only, disabled_at, exists (select 1 from workspace_mirrors m where m.workspace_id = w.id and m.live) as mirror_live, (select array_agg(distinct j.trigger->>'on') from job_installs j where j.workspace_id = w.id and j.removed_at is null and j.on_by is not null and j.trigger->>'on' = any($2::text[])) as jobs from workspaces w where id = $1", [workspaceId, JOB_ACTS]));
  }
  const jobs = (await spaceJobs(ctx, w.org_id)).get(workspaceId) ?? null;
  const self = (w.settings['approvals'] as Record<string, unknown> | undefined)?.['self_approve'];
  return { on: self === undefined || self === null ? null : String(self) !== 'false', id: w.id, slug: w.slug, owner_user_id: w.owner_user_id, read_only: w.read_only, disabled_at: w.disabled_at, mirror_live: held.mirrored.has(w.id), jobs };
}

/** The moves each of the organization's spaces runs a job for, held by the process under its `settings` number (VAN-3123 point 4). */
function spaceJobs(ctx: AppContext, orgId: string): Promise<ReadonlyMap<string, JobAct[]>> {
  return shared(ctx.db, orgId, ['settings'], 'space-jobs', async () => {
    const rows = await ctx.db.query<{ workspace_id: string; jobs: JobAct[] }>("select j.workspace_id, array_agg(distinct j.trigger->>'on') as jobs from job_installs j join workspaces w on w.id = j.workspace_id where w.org_id = $1 and j.removed_at is null and j.on_by is not null and j.trigger->>'on' = any($2::text[]) group by j.workspace_id", [orgId, JOB_ACTS]);
    return new Map(rows.map((r) => [r.workspace_id, r.jobs]));
  });
}

/** Whether a delegation that gives the agent the item was granted by its owner: the person, or one in the owning team. */
async function grantedByOwner(ctx: AppContext, item: ItemState, covers: readonly Standing[]): Promise<true | undefined> {
  const owner = item.owner;
  if (!owner || !covers.length) return undefined;
  const grantors = covers.map((s) => s.grantedBy);
  if (owner.kind === 'user') return grantors.includes(owner.id) ? true : undefined;
  const ofPerson = (await teams(ctx.db, item.orgId)).ofPerson;
  return grantors.some((g) => ofPerson.get(g)?.includes(owner.id)) ? true : undefined;
}

/** What a refusal adds for a stakeholder of the item's space: the standing that bounds them. */
const stakeSuffix = (c: Pick<Caller, 'stakes'>): string => (c.stakes ? `; ${stakeholderText(c.stakes)}` : '');

/** Throws 403 for a stakeholder's write to an item that is not their own request, naming the standing; `theirs` lets one through that the item puts to them, such as the answer to a question. */
export function requireNotStake(f: Found, theirs = false): void {
  if (f.caller.stakes && !theirs && !notesAsAsker(f)) throw forbidden(stakeholderText(f.caller.stakes));
}

/** Throws 403 unless the caller writes the item's workspace: being named grants moves, and no other write. */
export function requireAuthor(f: Found): void {
  requireNotManaged(f);
  if (f.locked) throw forbidden(f.locked);
  if (f.app) return;
  if (f.caller.role === 'viewer') throw forbidden(`you view ${f.item.key}'s space and change nothing in it; changes are for people who write it`);
  const own = f.item.askerId === f.caller.userId && rootOf(f.kind.definition) === 'request';
  if (f.caller.stakes && !own) throw forbidden(stakeholderText(f.caller.stakes));
  if (f.caller.role !== 'author') throw forbidden(own ? `${f.item.key} is your request: you add a note or a file to it, change its title and its words, open it or keep it private, say it repeats another, and make the moves its lifecycle gives you; other changes are for people who write its space${stakeSuffix(f.caller)}` : `${f.item.key} names you, which lets you make the moves its lifecycle gives you; other changes are for people who write its space`);
}

/** Throws 403 unless the caller writes the item's workspace, or is its asker: an asker adds a note, with files, to their own request, even when they cannot write its space (VAN-3155 point 12, VAN-2004). */
export function requireAuthorOrAsker(f: Found): void {
  if (notesAsAsker(f)) return;
  requireAuthor(f);
}

/** Throws 403 unless the caller, told of a request by a notice, may answer it with a public note (VAN-3155): anyone who reads it, save as its owner's manager or through a bundle, and nobody while its space takes no change. */
export function requireMayReply(f: Found): void {
  requireNotManaged(f);
  if (f.locked) throw forbidden(f.locked);
}

/** Whether the caller acts for themselves on the item, in person or through their agent: never a job, nor an automation token, which holds no more than its role (VAN-2014). */
const forThemselves = (f: Found): boolean => !f.caller.job && !f.caller.automation && !f.locked && !f.managed && !f.bundled;

/** Whether the caller is one of those who asked for the item, so they write public notes and files on it. */
export const notesAsAsker = (f: Found): boolean => forThemselves(f) && isAsker(f.item, f.caller.userId);

/** Whether the caller asked for the item first, so its words, who may read it, and its withdrawal are theirs (VAN-3155). */
export const ownsAsk = (f: Found): boolean => forThemselves(f) && f.item.askerId === f.caller.userId;

/**
 * Throws 403 unless the caller may work the item (VAN-3010): claim it, renew
 * the claim, and write the run that finishes it. Its workspace's authors and
 * the app that works its kind may; so may a person a role on a move out of
 * its state names, and an agent a standing delegation gives it, which is
 * how the queue offers it. Being named as asker or
 * holder grants moves alone.
 */
export function requireWorker(f: Found, members: Members): void {
  requireNotManaged(f);
  if (f.locked) throw forbidden(f.locked);
  if (f.app || f.caller.role === 'author') return;
  if (worksBy(f.kind.definition, f.item, f.caller, members)) return;
  if (f.caller.role === 'viewer') throw forbidden(`you view ${f.item.key}'s space; claiming it and writing its runs are for its space's authors and the roles its next moves name`);
  throw forbidden(`${f.item.key} names you, which lets you make the moves its lifecycle gives you; claiming it and writing its runs are for its space's authors and the roles its next moves name`);
}

/** Throws 403 when the caller reads the item only as its owner's manager (VAN-3108) or through a bundle (VAN-3049): they change nothing in it, a watch included. */
export function requireNotManaged(f: Pick<Found, 'item' | 'managed' | 'bundled'>): void {
  if (f.bundled) throw forbidden(`you read ${f.item.key} through a bundle, which changes nothing in it; only its space's writers change it`);
  if (f.managed) throw forbidden(`you read ${f.item.key} as its owner's manager or its scope's steward, which changes nothing in it; only its owner and their space's writers change it`);
}

/** Whether the caller reads the item as its owner's manager: a goal in a direct report's personal workspace (VAN-3108). */
async function isManaged(ctx: AppContext, item: ItemState, r: Reach): Promise<boolean> {
  if (r.manages && (await maybe(ctx.db, `select 1 as x from items i where i.id = $1 and ${managedSql('$2')}`, [item.id, r.userId]))) return true;
  return !!r.stewards && !!(await maybe(ctx.db, `select 1 as x from items i where i.id = $1 and ${stewardedSql('$2')}`, [item.id, [...r.stewards]]));
}

async function isNamed(ctx: AppContext, item: ItemState, r: Reach): Promise<boolean> {
  if (r.within && !r.within.includes(item.workspaceId)) return false;
  return !!(await maybe(ctx.db, `select 1 as x from item_named where item_id = $1 and reads = 'whole' and ((subject_kind = 'user' and subject_id = $2) or (subject_kind = 'team' and subject_id = any($3::text[]))) and ${openToNamed('$4')} limit 1`, [item.id, r.userId, [...r.teamIds], item.workspaceId]));
}

/** The space's name where a person is one of its stakeholders, and nothing more there. */
const stakesIn = async (ctx: AppContext, workspaceId: string, userId: string): Promise<string | undefined> => (await maybe<{ name: string }>(ctx.db, `select w.name from workspaces w where w.id = $1 and ${stakeholderSql('$1', '$2')}`, [workspaceId, userId]))?.name;

/** Whether the caller reads the item's public view: a request that names them as its asker, its approver, or its watcher, or is open where they file; or a roadmap item where they are a stakeholder (VAN-3155). */
async function readsPublic(ctx: AppContext, item: ItemState, r: Reach): Promise<boolean> {
  if (r.appKinds || (r.within && !r.within.includes(item.workspaceId))) return false;
  if (!r.within && (await maybe(ctx.db, `select 1 as x from items i where i.id = $1 and ${stakedSql('$2', '$3')}`, [item.id, r.userId, [...r.teamIds]]))) return true;
  return !!(await maybe(ctx.db, `select 1 as x from item_named n where n.item_id = $1 and ${publicNames('$5', '$4', '$2', '$3', !r.within)} and ${openToNamed('$4')} limit 1`, [item.id, r.userId, [...r.teamIds], item.workspaceId, item.orgId]));
}

/** The item a reference names, its key read with its state in one statement. */
async function itemOf(ctx: AppContext, orgId: string, ref: string): Promise<ItemState | undefined> {
  if (ITEM_KEY.test(ref)) return stateByKeyRead(ctx.db, orgId, ref);
  const id = await itemIdOf(ctx, orgId, ref);
  return id ? stateRead(ctx.db, id) : undefined;
}

/** The id behind a hub key or an owner's key, whoever may see it. */
export async function itemIdOf(ctx: AppContext, orgId: string, ref: string): Promise<string | undefined> {
  if (ITEM_KEY.test(ref)) return itemByKeyRead(ctx.db, orgId, ref);
  const m = OWNER_KEY.exec(ref);
  if (!m) throw new HttpError(400, `${ref} is not an item; name one by its key (VAN-12) or its kind and your own key (VAN:forms/1842)`);
  const kind = await kindNamed(ctx.db, orgId, m[1]!);
  if (!kind) return undefined;
  return (await maybe<{ id: string }>(ctx.db, 'select id from item_rows where kind_id = $1 and ref = $2', [kind.id, m[2]!]))?.id;
}
