/**
 * A project in one act (VAN-0007): a person names it and picks a starter,
 * and the hub writes the kinds it needs behind it, so nobody meets a kind
 * file. Every personal and team space gets its task list (VAN-3133) and
 * its work list on the agentic base (VAN-3135) from the worker, as soon
 * as the space is made: both ship with the hub, with no kind document
 * (VAN-3144).
 */
import { slug as slugOf } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Surface } from '../audit.ts';
import { requireWorkspace } from '../authz.ts';
import { maybe, type Db } from '../db/db.ts';
import { saveDocument } from '../documents/save.ts';
import { badRequest } from '../http.ts';
import { enqueue } from '../worker/jobs.ts';
import { createTeamWorkspace } from '../workspace-create.ts';
import { kindsIn, rootOf, type KindRow } from './kinds.ts';
import { registerBuiltin } from './register.ts';
import { PROJECT_STARTERS, type ProjectStarter } from './project-starters.ts';

/** The task list the hub gives a space is called this. */
export const TASK_LIST = 'Tasks';
/** The work list the hub gives a space (VAN-3135): work an agent ships, on the agentic base, with no gate a person must press. */
export const WORK_LIST = 'Work';

/** Whether a kind is on the agentic base: it builds on it, or follows its lifecycle through another kind. */
const agentic = (def: KindRow['definition']): boolean => def.base === 'agentic-work' || def.drawnIn.shipped === 'agentic-work';

/**
 * The lists every personal and team space keeps (VAN-3144): each ships
 * with the hub, so it has no kind document; its title, its slug in the
 * space, its base, and how a kind the space holds already serves as it, in
 * code and in SQL over `item_kinds k`.
 */
const SPACE_LISTS = [
  { title: TASK_LIST, slug: 'tasks', base: 'task', held: (def: KindRow['definition']) => rootOf(def) === 'task', sql: "coalesce(k.definition->>'root', k.definition->>'base') = 'task'" },
  { title: WORK_LIST, slug: 'work', base: 'agentic-work', held: agentic, sql: "(k.definition->>'base' = 'agentic-work' or k.definition->'drawnIn'->>'shipped' = 'agentic-work')" },
] as const;

interface KindSpec {
  readonly title: string;
  /** Its document's slug, which names it in the space. */
  readonly slug: string;
  readonly base: 'task' | 'roadmap-item' | 'unknown' | 'agentic-work';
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

/** The kinds a starter needs in a space, named for the project; a plan reuses the unknown kind a space keeps. */
async function kindsFor(db: Db, workspaceId: string, name: string, starter: ProjectStarter, held: readonly KindRow[]): Promise<KindSpec[]> {
  const own = await freeSlug(db, workspaceId, name);
  if (starter === 'tasks') return [{ title: name, slug: own, base: 'task' }];
  const tasks: KindSpec = { title: `${name} tasks`, slug: await freeSlug(db, workspaceId, `${name} tasks`, [own]), base: 'task' };
  const outcomes: KindSpec = { title: name, slug: own, base: 'roadmap-item', parts: [tasks.slug] };
  const unknowns: KindSpec[] = held.some((k) => rootOf(k.definition) === 'unknown') ? [] : [{ title: 'Unknowns', slug: await freeSlug(db, workspaceId, 'Unknowns', [own, tasks.slug]), base: 'unknown' }];
  return [tasks, outcomes, ...unknowns];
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
  const ws = input.space ? await requireWorkspace(ctx.db, p, input.space, 'author') : await createTeamWorkspace(ctx, p, who, { name }, { lists: false });
  const specs = await kindsFor(ctx.db, ws.id, name, input.starter, await kindsIn(ctx.db, p.orgId, [ws.id]));
  await writeKinds(ctx, { orgId: p.orgId, userId: p.userId, principal: p, who, surface: p.surface }, ws.id, specs, `New project: ${name}`);
  ctx.log.info('project.started', { workspaceId: ws.id, starter: input.starter, kinds: specs.map((k) => k.slug) });
  const lead = input.starter === 'plan' ? specs[1]! : specs[0]!;
  const kinds = [lead, ...specs.filter((k) => k !== lead)].map((k) => ({ kind: `${ws.slug}/${k.slug}`, name: k.title }));
  return { space: ws.slug, kinds, line: `${name}: ${input.space ? `in ${ws.slug}` : `a new space, ${ws.slug}`}, with ${kinds.map((k) => k.name).join(', ')}` };
}

/** The spaces the hub gives its lists: a person's own and a team's; a restricted area keeps none of its own (VAN-3133, VAN-3135). */
const LISTED = ['personal', 'team'] as const;

/** Gives a personal or team space each list it lacks, a task list and a work list; answers the addresses it made. The worker runs it for each such space made. */
export async function listsFor(ctx: AppContext, workspaceId: string): Promise<string[]> {
  return ctx.db.transaction(async (tx) => {
    const ws = await maybe<{ id: string; org_id: string; kind: string; slug: string; owner_user_id: string | null }>(tx, 'select id, org_id, kind, slug, owner_user_id from workspaces where id = $1 and kind = any($2::text[]) and disabled_at is null for update', [workspaceId, LISTED]);
    if (!ws || (ws.kind === 'personal' && !ws.owner_user_id)) return [];
    const held = await kindsIn(tx, ws.org_id, [workspaceId]);
    const made: string[] = [];
    for (const l of SPACE_LISTS.filter((x) => !held.some((k) => x.held(k.definition)))) {
      const kind = await registerBuiltin(tx, ws, l.base, l.slug, l.title);
      if (!kind) continue;
      ctx.log.info('project.space-list', { workspaceId, kind: ws.kind, base: l.base, address: kind.address });
      made.push(kind.address);
    }
    return made;
  });
}

/** Queues a space's lists; call inside the transaction that made the space. */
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
        and (${SPACE_LISTS.map((l) => `not exists (select 1 from item_kinds k where k.workspace_id = w.id and ${l.sql})`).join(' or ')})`,
    [LISTED],
  );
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
