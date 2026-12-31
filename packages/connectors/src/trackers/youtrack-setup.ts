/**
 * Reads a YouTrack project's setup for its mirror (VAN-3052): the values of
 * its State field as statuses, what a new issue must fill, and the agile
 * boards that show the project. YouTrack lets any state follow any other
 * unless a workflow stops it, so each status is a move from anywhere. About
 * once a day it also reads what the team uses, for the move report: its
 * fields with how many issues hold each, its saved searches, its boards'
 * sprints, and the workflows that act on it. It reads only.
 */
import { HttpError } from '../connector.ts';
import { all, type YtCtx, type YtProject } from './youtrack-client.ts';
import { asksFor, jqlOf } from './youtrack-query.ts';
import { SETUP_BOARDS_MAX, SETUP_COLUMNS_MAX, SETUP_STATUSES_MAX, type SetupBoard, type SetupStatus, type TrackerSetup } from './setup.ts';
import { USE_THINGS_MAX, type TrackerUses, type UsePart, type UsePartName, type UseThing } from './uses.ts';

interface YtBundleValue {
  id: string;
  name: string;
  isResolved?: boolean;
  ordinal?: number;
}
interface YtProjectField {
  id: string;
  canBeEmpty?: boolean;
  field?: { name?: string; fieldType?: { id?: string } };
  bundle?: { values?: YtBundleValue[] } | null;
  defaultValues?: { name?: string }[];
}
interface YtAgile {
  id: string;
  name: string;
  projects?: { id: string }[];
  sprintsSettings?: { disableSprints?: boolean; explicitQuery?: string | null } | null;
  columnSettings?: { field?: { name?: string } | null; columns?: { presentation?: string; fieldValues?: { name?: string }[]; wipLimit?: { max?: number | null } | null }[] } | null;
  sprints?: { name?: string; archived?: boolean }[];
}
interface YtWorkflow {
  id: string;
  name: string;
  title?: string | null;
  usages?: { project?: { id?: string } | null; isBroken?: boolean }[];
  rules?: { title?: string | null; name?: string }[];
}

const cut = (s: string, max = 300): string => (s.trim() || 'No name').slice(0, max);
const fieldName = (f: YtProjectField): string => f.field?.name ?? '';

/** Work nobody has begun, by the names teams give it. */
const WAITING = /^(new|submitted|registered|reported|planned|to ?do|backlog|.* backlog|triage)$/i;

/** Where a state files its issues: resolved is done, a waiting one is not started, and the rest are under way. */
function classOf(v: YtBundleValue, defaults: readonly string[]): SetupStatus['class'] {
  return v.isResolved ? 'done' : defaults.includes(v.name) || WAITING.test(v.name.trim()) ? 'not-started' : 'in-progress';
}

const valuesOf = (f: YtProjectField | undefined): YtBundleValue[] => [...(f?.bundle?.values ?? [])].sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0));

function boardOf(b: YtAgile, states: ReadonlyMap<string, string>, project: YtProject): SetupBoard {
  const byState = b.columnSettings?.field?.name === 'State';
  const read = jqlOf(b.sprintsSettings?.explicitQuery ?? '', project);
  return {
    id: cut(b.id, 100),
    name: cut(b.name, 200),
    type: b.sprintsSettings?.disableSprints ? 'kanban' : 'scrum',
    columns: (b.columnSettings?.columns ?? []).slice(0, SETUP_COLUMNS_MAX).map((c) => ({
      name: cut(c.presentation ?? '', 200),
      statuses: byState ? (c.fieldValues ?? []).flatMap((v) => states.get(v.name?.toLowerCase() ?? '') ?? []) : [],
      ...(c.wipLimit?.max ? { max: c.wipLimit.max } : {}),
    })),
    ...('problem' in read ? { unread: read.problem.slice(0, 500) } : { filter: read.jql.slice(0, 4000) }),
  };
}

/** What the project is made of, as this run read it; its uses are read from the same answers. */
export interface YoutrackParts {
  readonly setup: TrackerSetup;
  readonly fields: readonly YtProjectField[];
  readonly boards: readonly YtAgile[];
}

export async function readYoutrackSetup(ctx: YtCtx, project: YtProject): Promise<YoutrackParts> {
  const [fields, agiles] = await Promise.all([
    all<YtProjectField>(ctx, `/admin/projects/${encodeURIComponent(project.id)}/customFields?fields=id,canBeEmpty,field(name,fieldType(id)),bundle(values(id,name,isResolved,ordinal)),defaultValues(name)`),
    all<YtAgile>(ctx, '/agiles?fields=id,name,projects(id),sprintsSettings(disableSprints,explicitQuery),columnSettings(field(name),columns(presentation,fieldValues(name),wipLimit(max))),sprints(name,archived)'),
  ]);
  const state = fields.find((f) => fieldName(f) === 'State');
  const named = valuesOf(fields.find((f) => fieldName(f) === 'Type')).map((v) => cut(v.name, 200)).slice(0, 200);
  // A project with no types has one kind of issue, which moves through every state.
  const types = named.length ? named : ['Issue'];
  const defaults = (state?.defaultValues ?? []).flatMap((v) => v.name ?? []);
  const statuses = valuesOf(state).slice(0, SETUP_STATUSES_MAX).map((v): SetupStatus => ({ id: cut(v.id, 100), name: cut(v.name, 200), class: classOf(v, defaults), types }));
  const ids = new Map(statuses.map((s) => [s.name.toLowerCase(), s.id]));
  const boards = agiles.filter((b) => b.projects?.some((p) => p.id === project.id)).slice(0, SETUP_BOARDS_MAX);
  const needs = fields.filter((f) => f.canBeEmpty === false && !f.defaultValues?.length && !['State', 'Type'].includes(fieldName(f))).map((f) => ({ id: cut(fieldName(f), 200), name: cut(fieldName(f)) }));
  return {
    fields,
    boards,
    setup: {
      statuses,
      ...(statuses.length ? { workflows: [{ name: `${project.shortName} states`, types, transitions: statuses.map((s) => ({ id: s.id, name: s.name, to: s.id })) }], creates: types.map((type) => ({ type, needs })) } : {}),
      boards: boards.map((b) => boardOf(b, ids, project)),
      ...(project.desk ? { desk: { types: [], queues: [], targets: [] } } : {}),
    },
  };
}

/** The most issues one field's count reads. */
const COUNT_MAX = 5_000;

/** How many of the project's issues hold a field; undefined past what one count reads, and for a field YouTrack takes no search on. */
async function countOf(ctx: YtCtx, project: YtProject, field: string): Promise<number | undefined> {
  try {
    const n = (await all<{ id: string }>(ctx, `/issues?query=${encodeURIComponent(`project: {${project.shortName}} has: {${field}}`)}&fields=id`, { max: COUNT_MAX, expected: [400] })).length;
    return n < COUNT_MAX ? n : undefined;
  } catch (err) {
    if (err instanceof HttpError && err.status === 400) return undefined;
    throw err;
  }
}

/** What the team uses in YouTrack, each part read on its own, so one this token may not read says why and the rest still come. */
export async function readYoutrackUses(ctx: YtCtx, project: YtProject, parts: YoutrackParts): Promise<TrackerUses> {
  const part = async (name: UsePartName, reach: string, read: () => Promise<UseThing[]>): Promise<UsePart> => {
    try {
      const things = await read();
      return { part: name, things: things.slice(0, USE_THINGS_MAX), ...(things.length > USE_THINGS_MAX ? { more: things.length - USE_THINGS_MAX } : {}) };
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      return { part: name, things: [], unread: { why: (err as Error).message.slice(0, 500), reach } };
    }
  };
  const list = [
    await part('fields', 'Read Project in YouTrack', async () => {
      const things: UseThing[] = [];
      for (const f of parts.fields) {
        const count = await countOf(ctx, project, fieldName(f));
        things.push({ id: cut(f.id), name: cut(fieldName(f)), ...(count !== undefined ? { count } : {}) });
      }
      return things;
    }),
    await part('filters', 'Each owner shares theirs in YouTrack', async () =>
      (await all<{ id: string; name: string; query?: string }>(ctx, '/savedQueries?fields=id,name,query')).filter((q) => q.query && asksFor(q.query, project)).map((q): UseThing => {
        const read = jqlOf(q.query!, project);
        return { id: cut(q.id), name: cut(q.name), ...('jql' in read ? { query: read.jql.slice(0, 4000) } : { about: cut(`Searches ${q.query!.trim()}, but ${read.problem}`, 500) }) };
      })),
    await part('sprints', 'Read the board in YouTrack', async () =>
      parts.boards.filter((b) => !b.sprintsSettings?.disableSprints && b.sprints?.length).map((b) => ({ id: cut(b.id), name: cut(b.name), about: `${b.sprints!.length} ${b.sprints!.length === 1 ? 'sprint' : 'sprints'}` }))),
    await part('automations', 'Low-level Admin Read in YouTrack', async () =>
      (await all<YtWorkflow>(ctx, '/admin/workflows?fields=id,name,title,usages(project(id),isBroken),rules(name,title)')).flatMap((w): UseThing[] => {
        const here = w.usages?.find((u) => u.project?.id === project.id);
        const rules = (w.rules ?? []).flatMap((r) => r.title ?? r.name ?? []);
        return here ? [{ id: cut(w.id), name: cut(w.title ?? w.name), ...(rules.length ? { about: cut(rules.join('; '), 500) } : {}), ...(here.isBroken ? { off: true } : {}) }] : [];
      })),
  ];
  return { read: ctx.now().toISOString(), parts: list };
}
