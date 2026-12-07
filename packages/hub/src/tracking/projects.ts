/**
 * A project in one act (VAN-0007): a person names it and picks a starter,
 * and the hub writes the kinds it needs behind it, so nobody meets a kind
 * file. Every personal and team space gets its task list (VAN-3133) and
 * its work list on the agentic base (VAN-3135) the same way, from the
 * worker, as soon as the space is made.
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
import { kindsIn, prefixTaken, rootOf, type KindRow } from './kinds.ts';
import { PROJECT_STARTERS, type ProjectStarter } from './project-starters.ts';

/** The task list the hub gives a space is called this. */
export const TASK_LIST = 'Tasks';
/** The work list the hub gives a space (VAN-3135): work an agent ships, on the agentic base, with no gate a person must press. */
export const WORK_LIST = 'Work';

/** Whether a kind is on the agentic base: it builds on it, or follows its lifecycle through another kind. */
const agentic = (def: KindRow['definition']): boolean => def.base === 'agentic-work' || def.drawnIn.shipped === 'agentic-work';

/**
 * The lists every personal and team space keeps: each its title, the
 * letter its prefix ends with, its base, and how a kind the space holds
 * already serves as it, in code and in SQL over `item_kinds k`.
 */
const SPACE_LISTS = [
  { title: TASK_LIST, suffix: 'T', base: 'task', held: (def: KindRow['definition']) => rootOf(def) === 'task', sql: "coalesce(k.definition->>'root', k.definition->>'base') = 'task'" },
  { title: WORK_LIST, suffix: 'W', base: 'agentic-work', held: agentic, sql: "(k.definition->>'base' = 'agentic-work' or k.definition->'drawnIn'->>'shipped' = 'agentic-work')" },
] as const;

interface KindSpec {
  readonly title: string;
  readonly prefix: string;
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

/** The letters a prefix grows from: a name's initials when it has several words, else its first four letters. */
export function stemOf(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const raw = (words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] ?? '').slice(0, 4)).replace(/^[0-9]+/, '').slice(0, 6);
  return raw.length >= 2 ? raw : `${raw}PROJ`.slice(0, 4);
}

/** The first prefix free in the organization: the stem with its suffix, then with 2, 3, and on between them. */
async function freePrefix(db: Db, orgId: string, stem: string, suffix: string): Promise<string> {
  for (let n = 1; n < 100; n++) {
    const prefix = `${stem}${n === 1 ? '' : n}${suffix}`.slice(0, 12);
    if (!(await prefixTaken(db, orgId, prefix))) return prefix;
  }
  throw badRequest(`no prefix is free for ${stem}; name the project differently`);
}

/** A document slug the space does not hold yet. */
async function freeSlug(db: Db, workspaceId: string, title: string): Promise<string> {
  const base = slugOf(title) || 'tasks';
  for (let n = 1; ; n++) {
    const s = n === 1 ? base : `${base}-${n}`;
    if (!(await maybe(db, 'select 1 as x from documents where workspace_id = $1 and slug = $2', [workspaceId, s]))) return s;
  }
}

/** A kind file, as the hub writes it for a person. */
function kindYaml(k: KindSpec): string {
  const parts = k.parts?.length ? `, parts: [${k.parts.join(', ')}]` : '';
  return `title: ${JSON.stringify(k.title)}\nkind: { prefix: ${k.prefix}, name: ${JSON.stringify(k.title)}, base: ${k.base}${parts} }\nviews: []\n`;
}

async function writeKinds(ctx: AppContext, w: Writer, workspaceId: string, kinds: readonly KindSpec[], message: string): Promise<void> {
  for (const k of kinds) {
    const r = await saveDocument(ctx, { orgId: w.orgId, workspaceId, name: k.title, slug: await freeSlug(ctx.db, workspaceId, k.title), yaml: kindYaml(k), message, authorUserId: w.userId, ...(w.principal ? { writer: w.principal } : {}), who: w.who, surface: w.surface });
    if (r.status === 'conflict') throw badRequest(`kind ${k.prefix} could not be written; try again`);
  }
}

/** The kinds a starter needs in a space, named for the project; a plan reuses the unknown kind a space keeps. */
async function kindsFor(db: Db, orgId: string, name: string, starter: ProjectStarter, held: readonly KindRow[]): Promise<KindSpec[]> {
  const stem = stemOf(name);
  if (starter === 'tasks') return [{ title: name, prefix: await freePrefix(db, orgId, stem, ''), base: 'task' }];
  const tasks: KindSpec = { title: `${name} tasks`, prefix: await freePrefix(db, orgId, stem, 'T'), base: 'task' };
  const outcomes: KindSpec = { title: name, prefix: await freePrefix(db, orgId, stem, ''), base: 'roadmap-item', parts: [tasks.prefix] };
  const unknowns: KindSpec[] = held.some((k) => rootOf(k.definition) === 'unknown') ? [] : [{ title: 'Unknowns', prefix: await freePrefix(db, orgId, stem, 'U'), base: 'unknown' }];
  return [tasks, outcomes, ...unknowns];
}

export interface StartedProject {
  readonly space: string;
  /** The kinds made, the one to open first leading. */
  readonly kinds: readonly { readonly prefix: string; readonly name: string }[];
  readonly line: string;
}

/** Starts a project: in a space the person writes, or in a new space named for it; the kinds come from the starter. */
export async function startProject(ctx: AppContext, p: Principal, who: string, input: { name: string; starter: ProjectStarter; space?: string | undefined }): Promise<StartedProject> {
  const name = input.name.trim();
  if (!name) throw badRequest('a project needs a name');
  const ws = input.space ? await requireWorkspace(ctx.db, p, input.space, 'author') : await createTeamWorkspace(ctx, p, who, { name }, { lists: false });
  const specs = await kindsFor(ctx.db, p.orgId, name, input.starter, await kindsIn(ctx.db, p.orgId, [ws.id]));
  await writeKinds(ctx, { orgId: p.orgId, userId: p.userId, principal: p, who, surface: p.surface }, ws.id, specs, `New project: ${name}`);
  ctx.log.info('project.started', { workspaceId: ws.id, starter: input.starter, kinds: specs.map((k) => k.prefix) });
  const lead = input.starter === 'plan' ? specs[1]! : specs[0]!;
  const kinds = [lead, ...specs.filter((k) => k !== lead)].map((k) => ({ prefix: k.prefix, name: k.title }));
  return { space: ws.slug, kinds, line: `${name}: ${input.space ? `in ${ws.slug}` : `a new space, ${ws.slug}`}, with ${kinds.map((k) => `${k.prefix} (${k.name})`).join(', ')}` };
}

/** The spaces the hub gives its lists: a person's own and a team's; a restricted area keeps none of its own (VAN-3133, VAN-3135). */
const LISTED = ['personal', 'team'] as const;

/** Gives a personal or team space each list it lacks, a task list and a work list; answers the prefixes it made. The worker runs it for each such space made. */
export async function listsFor(ctx: AppContext, workspaceId: string): Promise<string[]> {
  const ws = await maybe<{ org_id: string; kind: string; name: string; slug: string; owner_user_id: string | null }>(ctx.db, 'select org_id, kind, name, slug, owner_user_id from workspaces where id = $1 and kind = any($2::text[]) and disabled_at is null', [workspaceId, LISTED]);
  if (!ws || (ws.kind === 'personal' && !ws.owner_user_id)) return [];
  const held = await kindsIn(ctx.db, ws.org_id, [workspaceId]);
  // A person's prefix grows from their slug, never from the initials of their name; a team's from its name.
  const stem = stemOf(ws.kind === 'personal' ? ws.slug.replace(/-/g, '') : ws.name);
  const made: string[] = [];
  for (const l of SPACE_LISTS.filter((x) => !held.some((k) => x.held(k.definition)))) {
    const spec: KindSpec = { title: l.title, prefix: await freePrefix(ctx.db, ws.org_id, stem, l.suffix), base: l.base };
    await writeKinds(ctx, { orgId: ws.org_id, userId: ws.owner_user_id, who: 'hub', surface: 'worker' }, workspaceId, [spec], `a ${l.title.toLowerCase()} list for this space`);
    ctx.log.info('project.space-list', { workspaceId, kind: ws.kind, base: l.base, prefix: spec.prefix });
    made.push(spec.prefix);
  }
  return made;
}

/** Queues a space's lists; call inside the transaction that made the space. */
export async function queueLists(db: Db, orgId: string, workspaceId: string): Promise<void> {
  await enqueue(db, { orgId, kind: 'space-lists', payload: { workspace: workspaceId }, dedupeKey: `space-lists:${workspaceId}` });
}

/**
 * Gives every personal and team space each list it lacks. The worker runs
 * it as it starts, so the code that writes the lists is the release that
 * decided which spaces get one, never a worker still running the one
 * before. Two workers that start at once pick the same slug and prefix for
 * a space, so the second write is refused and the space keeps one.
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
