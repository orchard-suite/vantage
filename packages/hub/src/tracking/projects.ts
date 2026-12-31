/**
 * A project in one act (VAN-0007): a person names it and picks a starter,
 * and the hub writes the kinds it needs behind it, so nobody meets a kind
 * file. Every personal and team space gets its task list (VAN-3133) and
 * its work list on the base for people's work (VAN-3154) from the worker,
 * as soon as the space is made, and a list on the agentic base (VAN-3135)
 * once it connects a repository: each ships with the hub, with no kind
 * document (VAN-3144). A list only the hub or an agent files into, the
 * Orders list (VAN-5049), is made with its first item instead.
 */
import { slug as slugOf } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Surface } from '../audit.ts';
import { accessibleWorkspaces, requireWorkspace } from '../authz.ts';
import { maybe, type Db } from '../db/db.ts';
import { saveDocument } from '../documents/save.ts';
import { requireFiles } from '../filers.ts';
import { badRequest } from '../http.ts';
import { enqueue } from '../worker/jobs.ts';
import { createTeamWorkspace } from '../workspace-create.ts';
import { builtinDef, jobKindOf, kindNamed, kindsIn, kindSlug, rootOf, standsOn, type KindRow } from './kinds.ts';
import { registerBuiltin } from './register.ts';
import { requireLead } from '../leads.ts';
import { PROJECT_STARTERS, type ProjectStarter } from './project-starters.ts';

/** The task list the hub gives a space is called this. */
export const TASK_LIST = 'Tasks';

/** The task kind a space keeps: the one named for the space's task list first, else its first. */
export function taskKindIn(kinds: readonly KindRow[]): KindRow | undefined {
  const tasks = kinds.filter((k) => rootOf(k.definition) === 'task');
  return tasks.find((k) => k.name === TASK_LIST) ?? tasks[0];
}

/** The work list a space keeps (VAN-3154): the kind its Work list is, else none. */
export function workKindIn(kinds: readonly KindRow[]): KindRow | undefined {
  return kinds.find((k) => SPACE_LISTS[1].held(k.definition));
}
/** The work list the hub gives a space (VAN-3154): the work people do and close by hand, as a tracker gives it. */
export const WORK_LIST = 'Work';
/** The name of the list a space keeps its plans in (VAN-3211), made with its first plan. */
export const PLAN_LIST = 'Plans';
/** The list of proposals a space gets with the first one the hub files for it (VAN-3164): a move into now that waits for its owner's yes. */
export const PROPOSAL_LIST = 'Proposals';
/** The list of requests a person's own space gets with the first one filed there (VAN-3155 point 19): what their manager asks of them. */
export const REQUEST_LIST = 'Requests';
/** The list a space gets when it connects a repository (VAN-3135, VAN-3154): work an agent builds and proof ships. */
export const AGENTIC_LIST = 'Agentic work';

/** Whether a kind is on a shipped base: by itself or through the kinds it builds on. */
const onBase = (def: KindRow['definition'], base: 'agentic-work' | 'people-work' | 'hybrid-work'): boolean => standsOn(def) === base;
const baseSql = (base: string): string => `coalesce(k.definition->>'stands', case when k.definition->>'base' = '${base}' then '${base}' end, k.definition->'drawnIn'->>'shipped') = '${base}'`;

/** The connectors that read a repository, so a space that has one gets the agentic list. */
const repositoryConnectors = (ctx: Pick<AppContext, 'connectors'>): string[] => ctx.connectors.list().filter((c) => c.readsRepository).map((c) => c.id);
/** Whether the space `w` has a connector among parameter `n`, the ids of those that read a repository. */
const repositorySql = (n: number): string => `exists (select 1 from sources s where s.workspace_id = w.id and s.connector = any($${n}::text[]))`;

/**
 * The lists every personal and team space keeps (VAN-3144): each ships
 * with the hub, so it has no kind document; its title, its slug in the
 * space, its base, and how a kind the space holds already serves as it, in
 * code and in SQL over `item_kinds k`.
 */
const SPACE_LISTS = [
  { title: TASK_LIST, slug: 'tasks', base: 'task', repository: false, held: (def: KindRow['definition']) => rootOf(def) === 'task', sql: "k.root = 'task'" },
  // A space made before VAN-3154 whose Work list holds items keeps it on the agentic base, and that serves as its work list too; so does a kind on the hybrid base (VAN-3063).
  { title: WORK_LIST, slug: 'work', base: 'people-work', repository: false, held: (def: KindRow['definition']) => onBase(def, 'people-work') || onBase(def, 'agentic-work') || onBase(def, 'hybrid-work'), sql: `(${baseSql('people-work')} or ${baseSql('agentic-work')} or ${baseSql('hybrid-work')})` },
  { title: AGENTIC_LIST, slug: 'agentic-work', base: 'agentic-work', repository: true, held: (def: KindRow['definition']) => onBase(def, 'agentic-work'), sql: baseSql('agentic-work') },
] as const;

interface KindSpec {
  readonly title: string;
  /** Its document's slug, which names it in the space. */
  readonly slug: string;
  readonly base: 'task' | 'roadmap-item' | 'agentic-work';
  readonly parts?: readonly string[];
}

/** Who writes the kinds: a person through a page or a tool, or the hub for a space it gives a task list. */
interface Writer {
  readonly orgId: string;
  /** The person named as the kinds' author; none when the hub writes them for a team space nobody owns. */
  readonly userId: string | null;
  readonly principal?: Principal;
  readonly who: string;
  readonly surface: Surface;
}

/** A document slug the space does not hold yet, nor any in `taken`. */
async function freeSlug(db: Db, workspaceId: string, title: string, taken: readonly string[] = []): Promise<string> {
  const base = slugOf(title) || 'tasks';
  for (let n = 1; ; n++) {
    const s = n === 1 ? base : `${base}-${n}`;
    if (!taken.includes(s) && !(await maybe(db, 'select 1 as x from documents where workspace_id = $1 and slug = $2', [workspaceId, s])) && !(await maybe(db, "select 1 as x from item_kinds where workspace_id = $1 and split_part(address, '/', 2) = $2", [workspaceId, s]))) return s;
  }
}

/** A kind file, as the hub writes it for a person. */
function kindYaml(k: KindSpec): string {
  const parts = k.parts?.length ? `, parts: [${k.parts.join(', ')}]` : '';
  return `title: ${JSON.stringify(k.title)}\nkind: { name: ${JSON.stringify(k.title)}, base: ${k.base}${parts} }\nviews: []\n`;
}

async function writeKinds(ctx: AppContext, w: Writer, workspaceId: string, kinds: readonly KindSpec[], message: string): Promise<void> {
  for (const k of kinds) {
    const r = await saveDocument(ctx, { orgId: w.orgId, workspaceId, name: k.title, slug: k.slug, yaml: kindYaml(k), message, authorUserId: w.userId, ...(w.principal ? { writer: w.principal } : {}), who: w.who, surface: w.surface });
    if (r.status === 'conflict') throw badRequest(`kind ${k.title} could not be written; try again`);
  }
}

/** The kinds a starter needs in a space, named for the project: a to-do, and for a plan a roadmap over it (VAN-3201 keeps a space to few kinds). */
async function kindsFor(db: Db, workspaceId: string, name: string, starter: ProjectStarter): Promise<KindSpec[]> {
  const own = await freeSlug(db, workspaceId, name);
  if (starter === 'tasks') return [{ title: name, slug: own, base: 'task' }];
  const tasks: KindSpec = { title: `${name} tasks`, slug: await freeSlug(db, workspaceId, `${name} tasks`, [own]), base: 'task' };
  const outcomes: KindSpec = { title: name, slug: own, base: 'roadmap-item', parts: [tasks.slug] };
  return [tasks, outcomes];
}

export interface StartedProject {
  readonly space: string;
  /** The kinds made, each by its address, the one to open first leading. */
  readonly kinds: readonly { readonly kind: string; readonly name: string }[];
  readonly line: string;
}

/** Starts a project: in a space the person writes, or in a new space named for it; the kinds come from the starter. */
export async function startProject(ctx: AppContext, p: Principal, who: string, input: { name: string; starter: ProjectStarter; space?: string | undefined }): Promise<StartedProject> {
  const name = input.name.trim();
  if (!name) throw badRequest('a project needs a name');
  const held = input.space ? await requireWorkspace(ctx.db, p, input.space, 'author') : undefined;
  // A project adds kinds, which only the space's leads do (VAN-3179); a new space's maker owns it.
  if (held) await requireLead(ctx.db, p, held, 'kinds');
  const ws = held ?? (await createTeamWorkspace(ctx, p, who, { name }, { lists: false }));
  const specs = await kindsFor(ctx.db, ws.id, name, input.starter);
  await writeKinds(ctx, { orgId: p.orgId, userId: p.userId, principal: p, who, surface: p.surface }, ws.id, specs, `New project: ${name}`);
  ctx.log.info('project.started', { workspaceId: ws.id, starter: input.starter, kinds: specs.map((k) => k.slug) });
  const lead = input.starter === 'plan' ? specs[1]! : specs[0]!;
  const kinds = [lead, ...specs.filter((k) => k !== lead)].map((k) => ({ kind: `${ws.slug}/${k.slug}`, name: k.title }));
  return { space: ws.slug, kinds, line: `${name}: ${input.space ? `in ${ws.slug}` : `a new space, ${ws.slug}`}, with ${kinds.map((k) => k.name).join(', ')}` };
}

/** The spaces the hub gives its lists: a person's own and a team's; a restricted area keeps none of its own (VAN-3133, VAN-3135). */
const LISTED = ['personal', 'team'] as const;

/** Gives a personal or team space each list it lacks, a task list, a work list, and once it connects a repository an agentic list; answers the addresses it made. The worker runs it for each such space made, and for a space that connects a repository. */
export async function listsFor(ctx: AppContext, workspaceId: string): Promise<string[]> {
  return ctx.db.transaction(async (tx) => {
    const ws = await maybe<{ id: string; org_id: string; kind: string; slug: string; owner_user_id: string | null }>(tx, 'select id, org_id, kind, slug, owner_user_id from workspaces where id = $1 and kind = any($2::text[]) and disabled_at is null for update', [workspaceId, LISTED]);
    if (!ws || (ws.kind === 'personal' && !ws.owner_user_id)) return [];
    const held = await kindsIn(tx, ws.org_id, [workspaceId]);
    const repository = !!(await maybe(tx, 'select 1 as x from sources where workspace_id = $1 and connector = any($2::text[])', [workspaceId, repositoryConnectors(ctx)]));
    const made: string[] = [];
    for (const l of SPACE_LISTS.filter((x) => (repository || !x.repository) && !held.some((k) => x.held(k.definition)))) {
      const kind = await registerBuiltin(tx, ws, l.base, l.slug, l.title);
      if (!kind) continue;
      ctx.log.info('project.space-list', { workspaceId, kind: ws.kind, base: l.base, address: kind.address });
      made.push(kind.address);
    }
    return made;
  });
}

/** Whether a connector reads a repository, so its space gets the agentic list (VAN-3154). */
export const bringsRepository = (ctx: Pick<AppContext, 'connectors'>, connector: string): boolean => !!ctx.connectors.get(connector)?.readsRepository;

/** Queues a space's lists; call inside the transaction that made the space, or that connected its first repository. */
export async function queueLists(db: Db, orgId: string, workspaceId: string): Promise<void> {
  await enqueue(db, { orgId, kind: 'space-lists', payload: { workspace: workspaceId }, dedupeKey: `space-lists:${workspaceId}` });
}

/**
 * Gives every personal and team space each list it lacks. The worker runs
 * it as it starts, so the code that makes the lists is the release that
 * decided which spaces get one, never a worker still running the one
 * before. Two workers that start at once lock the space in turn, so it
 * keeps one of each.
 */
export async function backfillLists(ctx: AppContext): Promise<number> {
  const rows = await ctx.db.query<{ id: string }>(
    `select w.id from workspaces w
      where w.kind = any($1::text[]) and w.disabled_at is null and (w.kind <> 'personal' or w.owner_user_id is not null)
        and (${SPACE_LISTS.map((l) => `(${l.repository ? `${repositorySql(2)} and ` : ''}not exists (select 1 from item_kinds k where k.workspace_id = w.id and ${l.sql}))`).join(' or ')})`,
    [LISTED, repositoryConnectors(ctx)],
  );
  await bringOver(ctx);
  let made = 0;
  for (const r of rows) {
    try {
      made += (await listsFor(ctx, r.id)).length;
    } catch (err) {
      ctx.log.warn('project.space-list.failed', { workspaceId: r.id, error: err as Error });
    }
  }
  return made;
}

/**
 * Brings each space made before VAN-3154 onto the base for people's work:
 * a first-day work list on the agentic base that holds no item, in a space
 * that connects no repository, takes `people-work` in place, keeping its
 * address and id. One that holds an item stays as it is. Answers how many
 * it brought over.
 */
export async function bringOver(ctx: AppContext): Promise<number> {
  const rows = await ctx.db.query<{ id: string; name: string }>(
    `update item_kinds k set builtin = 'people-work', definition = $1::jsonb
       from workspaces w
      where k.workspace_id = w.id and k.builtin = 'agentic-work' and k.address = w.slug || '/work' and w.kind = any($2::text[])
        and not exists (select 1 from item_rows i where i.kind_id = k.id)
        and not ${repositorySql(3)}
      returning k.id, k.name`,
    [JSON.stringify(builtinDef('people-work', WORK_LIST)), LISTED, repositoryConnectors(ctx)],
  );
  // A list named other than Work keeps its name in its definition.
  for (const r of rows.filter((x) => x.name !== WORK_LIST)) await ctx.db.query('update item_kinds set definition = $2::jsonb where id = $1', [r.id, JSON.stringify(builtinDef('people-work', r.name))]);
  if (rows.length) ctx.log.info('project.space-list.brought-over', { kinds: rows.map((r) => r.id) });
  return rows.length;
}

/** The lists of a job the hub makes with their first item (VAN-3201): each one's base and name. */
const JOB_LISTS = { plans: ['plan', PLAN_LIST], proposals: ['proposal', PROPOSAL_LIST] } as const;

/** The space and the list a name like `<space>/proposals` or `<space>/work/proposals` names, when it names one of those lists. */
function jobListNamed(name: string): { space: string; list: keyof typeof JOB_LISTS } | null {
  const m = /^([a-z0-9][a-z0-9-]*)\/(?:work\/)?(proposals|plans)$/.exec(name.trim());
  return m ? { space: m[1]!, list: m[2] as keyof typeof JOB_LISTS } : null;
}

/** A space, or its request list by address, as `<space>`, `<space>/requests`, or `<space>/work/requests`; a list a space already had under that name moves this one to the next number. */
const OWN_DESK = /^([a-z0-9][a-z0-9-]*)(\/(?:work\/)?requests(?:-\d+)?)?$/;

/**
 * The request list of the person's own space a name means (VAN-3155 point 19), by the space or by the list: the one it
 * keeps, or before anyone filed there the one the hub will make, which has no id yet. Undefined for any other space.
 */
export async function ownDesk(db: Db, orgId: string, name: string): Promise<KindRow | undefined> {
  const slug = OWN_DESK.exec(name.trim())?.[1];
  const ws = slug ? await maybe<{ id: string; slug: string }>(db, "select id, slug from workspaces where org_id = $1 and slug = $2 and kind = 'personal' and owner_user_id is not null and disabled_at is null", [orgId, slug]) : undefined;
  if (!ws) return undefined;
  const kept = await jobKindOf(db, orgId, { id: ws.id }, 'request');
  if (kept) return kept;
  return { id: '', org_id: orgId, workspace_id: ws.id, document_id: null, address: `${ws.slug}/${await freeSlug(db, ws.id, REQUEST_LIST)}`, name: REQUEST_LIST, definition: builtinDef('request', REQUEST_LIST), version_id: '', series_id: null, was: [], builtin: 'request' };
}

/** The request list of a person's own space, made now for whoever may file there, or for the asker of a request sent on to it. */
export async function madeDesk(ctx: AppContext, p: Principal, desk: KindRow, o: { readonly asker?: string } = {}): Promise<KindRow | undefined> {
  if (desk.id) return desk;
  await requireFiles(ctx.db, p, desk.workspace_id, o);
  return ctx.db.transaction(async (tx) => {
    const ws = await maybe<{ id: string; org_id: string; slug: string }>(tx, 'select id, org_id, slug from workspaces where id = $1 and disabled_at is null for update', [desk.workspace_id]);
    if (!ws) return undefined;
    const kept = (await kindsIn(tx, ws.org_id, [ws.id])).find((k) => rootOf(k.definition) === 'request');
    if (kept) return kept;
    const kind = await registerBuiltin(tx, ws, 'request', kindSlug(desk), REQUEST_LIST);
    if (kind) ctx.log.info('project.space-list', { workspaceId: ws.id, base: 'request', address: kind.address });
    return kind;
  });
}

/** Why a read of such a list finds no kind before its first item: the hub makes it then, so the reader writes there. */
export async function unmadeList(db: Db, orgId: string, name: string): Promise<string | undefined> {
  const job = jobListNamed(name);
  const slug = job ? undefined : (await ownDesk(db, orgId, name))?.address.split('/')[0];
  if (slug) return `${slug} keeps no ${REQUEST_LIST} list yet: in a person's own space the hub makes it with the first request their manager writes to ${slug}/work/requests (VAN-3155)`;
  return job ? `${job.space} keeps no ${JOB_LISTS[job.list][1]} list yet: the hub makes it with the first item written to ${job.space}/work/${job.list}, so write that item there (VAN-3201)` : undefined;
}

/**
 * The kind a new item is filed to: the kind the name names, or, for
 * `<space>/proposals` or `<space>/plans` in a personal
 * or team space the caller authors in, the space's list of that job: the
 * one it keeps under whatever name, or its Orders (VAN-5049), Proposals
 * (VAN-3164), or Plans (VAN-3211) list, made now. The hub files those itself, so a space keeps no empty list of
 * them, and an agent's proposal always has a list to go to (VAN-3201).
 * A person's own space gets its request list the same way, for the person's
 * manager, who opens nothing else there.
 */
export async function kindToFile(ctx: AppContext, p: Principal, name: string): Promise<KindRow | undefined> {
  const named = await kindNamed(ctx.db, p.orgId, name);
  if (named || p.module) return named;
  const job = jobListNamed(name);
  if (!job) {
    const desk = await ownDesk(ctx.db, p.orgId, name);
    return desk && madeDesk(ctx, p, desk);
  }
  const [base, title] = JOB_LISTS[job.list];
  const space = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === job.space && w.role === 'author');
  if (!space) return undefined;
  return ctx.db.transaction(async (tx) => {
    const ws = await maybe<{ id: string; org_id: string; slug: string }>(tx, 'select id, org_id, slug from workspaces where id = $1 and kind = any($2::text[]) and disabled_at is null for update', [space.id, LISTED]);
    if (!ws) return undefined;
    const kept = (await kindsIn(tx, ws.org_id, [ws.id])).find((k) => rootOf(k.definition) === base);
    if (kept) return kept;
    const kind = await registerBuiltin(tx, ws, base, job.list, title);
    if (kind) ctx.log.info('project.space-list', { workspaceId: ws.id, base, address: kind.address });
    return kind;
  });
}
