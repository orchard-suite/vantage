/**
 * Reads what a team uses in Jira, for its mirror's move report (VAN-3052,
 * VAN-3175): the project's workflows, custom fields, filters, sprints,
 * automations, and add-ons, and a service project's request types, queues,
 * targets, and approvals. Its boards and dashboards are the setup's own. Each part is read on its own, so
 * one this account may not read says why and what would open it, and the
 * rest still come. The whole read has a time of its own (`USES_MS`): a part
 * the time ran out on says so, and the run goes on. It reads only.
 */
import { fetchJson, HttpError, type ConnectorContext } from '../connector.ts';
import { jiraHeaders, jiraSite } from '../connectors/jira/client.ts';
import type { JiraSource } from './jira.ts';
import { addonsPart, type JiraField, type JiraWorkflow, type Workflows } from './jira-addons.ts';
import { ask, countOf, eachOf, REFUSED, type Held, type UsesRead } from './jira-ask.ts';
import type { SetupDashboards } from './dashboards.ts';
import { namesProject } from './jira-dashboards.ts';
import type { SetupBoard, TrackerSetup } from './setup.ts';
import { USE_THINGS_MAX, type TrackerUses, type Unread, type UsePart, type UsePartName, type UseThing } from './uses.ts';

/** The most time one read of a team's uses takes. */
export const USES_MS = 240_000;
/** How many of the newest tickets say which targets the project times. */
const TARGET_TICKETS = 5;
const PAGE = 50;

interface Page<T> {
  readonly values?: readonly T[];
  readonly isLast?: boolean;
  readonly isLastPage?: boolean;
  readonly total?: number;
}

/** Every value of a paged list, at most `max`; `start` is what the list calls where a page begins, and `size` how many it holds. */
async function pages<T>(r: UsesRead, path: string, o: { readonly start?: string; readonly size?: string; readonly max?: number } = {}): Promise<{ list: T[]; more: number }> {
  const { start = 'startAt', size = 'maxResults', max = USE_THINGS_MAX } = o;
  const list: T[] = [];
  let total = 0;
  for (;;) {
    const page = await ask<Page<T>>(r, `${path}${path.includes('?') ? '&' : '?'}${start}=${list.length}&${size}=${PAGE}`);
    const values = page.values ?? [];
    list.push(...values);
    total = Math.max(page.total ?? 0, list.length);
    if (!values.length || (page.isLast ?? page.isLastPage ?? true)) return { list: list.slice(0, max), more: Math.max(0, list.length - max) };
    if (list.length >= max) return { list: list.slice(0, max), more: Math.max(1, total - max) };
  }
}

const cut = (s: string, max = 300): string => (s.trim() || 'No name').slice(0, max);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

interface WorkflowPage {
  readonly statuses?: readonly { readonly statusReference: string; readonly name: string }[];
  readonly values?: readonly JiraWorkflow[];
  readonly isLast?: boolean;
}

async function readWorkflows(r: UsesRead): Promise<Workflows> {
  const names = new Map<string, string>();
  const list: JiraWorkflow[] = [];
  for (;;) {
    const page = await ask<WorkflowPage>(r, `/rest/api/3/workflows/search?projectId=${encodeURIComponent(r.project.id)}&expand=values.transitions&startAt=${list.length}&maxResults=${PAGE}`);
    for (const s of page.statuses ?? []) names.set(s.statusReference, s.name);
    list.push(...(page.values ?? []));
    if (page.isLast !== false || !page.values?.length || list.length >= USE_THINGS_MAX) return { names, list: list.slice(0, USE_THINGS_MAX) };
  }
}

const workflowsPart = (w: Workflows): Held => ({ things: w.list.map((x) => ({ id: cut(x.id), name: cut(x.name), about: `${plural(x.statuses?.length ?? 0, 'status', 'statuses')}, ${plural(x.transitions?.length ?? 0, 'move')}` })) });

/** The steps a workflow waits at until somebody approves. */
const approvalsPart = (w: Workflows): Held => ({
  things: w.list.flatMap((x) =>
    (x.statuses ?? []).flatMap((s) => (s.approvalConfiguration && String(s.approvalConfiguration.active) !== 'false' ? [{ id: cut(`${x.id}/${s.statusReference}`), name: cut(w.names.get(s.statusReference) ?? s.statusReference), about: cut(`An approval in ${x.name}`, 500) }] : [])),
  ),
});

/** Each custom field on the project, with how many of its tickets hold it. */
async function fieldsPart(r: UsesRead, fields: readonly JiraField[], more: number): Promise<Held> {
  const things = await eachOf(fields, async (f): Promise<UseThing> => {
    const n = f.id.replace(/^customfield_/, '');
    const count = await countOf(r, `project = ${r.project.id} AND cf[${n}] is not EMPTY`);
    return { id: cut(f.id), name: cut(f.name), ...(count !== undefined ? { count } : {}) };
  });
  return { things, ...(more ? { more } : {}) };
}

interface JiraFilter {
  readonly id: string;
  readonly name: string;
  readonly jql?: string;
  readonly approximateLastUsed?: string;
}

const PRIVATE_FILTERS: Unread = { why: "Filters their owners keep private are not in Jira's list for this account.", reach: 'Administer Jira, or each owner shares theirs' };

/** The filters that name the project, less the ones its boards use: with Administer Jira, private ones too. */
async function filtersPart(r: UsesRead, boards: readonly SetupBoard[]): Promise<Held> {
  const path = '/rest/api/3/filter/search?expand=jql,approximateLastUsed';
  const max = 5000;
  let unread: Unread | undefined;
  const read = await pages<JiraFilter>(r, `${path}&overrideSharePermissions=true`, { max }).catch((err: unknown) => {
    if (!(err instanceof HttpError) || !REFUSED.includes(err.status)) throw err;
    unread = PRIVATE_FILTERS;
    return pages<JiraFilter>(r, path, { max });
  });
  const mine = read.list.filter((f) => f.jql && namesProject(f.jql, r.project));
  const onBoard = new Set(boards.flatMap((b) => (b.filter ? [b.filter.trim()] : [])));
  const shown = mine.filter((f) => !onBoard.has(f.jql!.trim().slice(0, 4000)));
  const things = shown.slice(0, USE_THINGS_MAX).map((f): UseThing => {
    const used = /^\d{4}-\d{2}-\d{2}/.exec(f.approximateLastUsed ?? '')?.[0];
    return { id: cut(String(f.id)), name: cut(f.name), query: f.jql!.slice(0, 4000), ...(used ? { used } : {}) };
  });
  return { things, ...(shown.length > things.length ? { more: shown.length - things.length } : {}), ...(unread ? { unread } : {}) };
}

/** Each board that runs in sprints, with how many it held and the one running now. */
async function sprintsPart(r: UsesRead, boards: readonly SetupBoard[]): Promise<Held> {
  const things: UseThing[] = [];
  for (const b of boards.filter((x) => x.type !== 'kanban')) {
    const read = await pages<{ readonly id: number; readonly name: string; readonly state?: string }>(r, `/rest/agile/1.0/board/${encodeURIComponent(b.id)}/sprint`).catch((err: unknown) => {
      // A board that never ran a sprint answers 400.
      if (err instanceof HttpError && err.status === 400) return { list: [], more: 0 };
      throw err;
    });
    if (!read.list.length) continue;
    const now = read.list.filter((s) => s.state === 'active').map((s) => s.name);
    things.push({ id: cut(b.id), name: cut(b.name), about: `${read.more ? 'More than ' : ''}${plural(read.list.length, 'sprint')}${now.length ? `; running now: ${now.join(', ')}` : '; none running now'}`.slice(0, 500) });
  }
  return { things };
}

/** The module of each tile of the shared dashboards that shows the project, by itself or by a filter that names it. */
function tilesOf(r: UsesRead, d: SetupDashboards | undefined): string[] {
  const mine = new Set((d?.filters ?? []).filter((f) => f.jql && namesProject(f.jql, r.project)).map((f) => f.id));
  return (d?.list ?? []).flatMap((x) => x.tiles.filter((t) => t.project === r.project.id || (t.filter !== undefined && mine.has(t.filter))).map((t) => t.kind));
}

interface Rules {
  readonly links?: { readonly next?: string | null };
  readonly data?: readonly { readonly uuid: string; readonly name: string; readonly state?: string; readonly ruleScopeARIs?: readonly string[] }[];
}

/** The rules that run on the project, by themselves or as rules for every project. */
async function automationsPart(r: UsesRead): Promise<Held> {
  const { cloudId } = await ask<{ readonly cloudId: string }>(r, '/_edge/tenant_info');
  const path = `/gateway/api/automation/public/jira/${encodeURIComponent(cloudId)}/rest/v1/rule/summary`;
  const things: UseThing[] = [];
  const seen = new Set<string>();
  for (let next = '?limit=100'; next && !seen.has(next); ) {
    seen.add(next);
    const page = await ask<Rules>(r, `${path}${next}`);
    for (const x of page.data ?? []) {
      const scopes = x.ruleScopeARIs ?? [];
      const own = scopes.some((s) => s.endsWith(`:project/${r.project.id}`));
      const every = scopes.some((s) => /:site\/[^/]+$/.test(s));
      if (own || every) things.push({ id: cut(x.uuid), name: cut(x.name), about: every && !own ? 'Runs on every project' : 'Runs on this project', ...(x.state === 'DISABLED' ? { off: true } : {}) });
    }
    const at = page.links?.next?.indexOf('?') ?? -1;
    next = at >= 0 ? page.links!.next!.slice(at) : '';
  }
  return { things: things.slice(0, USE_THINGS_MAX), ...(things.length > USE_THINGS_MAX ? { more: things.length - USE_THINGS_MAX } : {}) };
}

const DESK = { start: 'start', size: 'limit' } as const;

async function deskPart(r: UsesRead, what: 'requesttype' | 'queue'): Promise<Held> {
  const { list, more } = await pages<{ readonly id: string; readonly name: string; readonly jql?: string }>(r, `/rest/servicedeskapi/servicedesk/${encodeURIComponent(r.project.key)}/${what}`, DESK);
  return { things: list.map((x) => ({ id: cut(String(x.id)), name: cut(x.name), ...(x.jql ? { query: x.jql.slice(0, 4000) } : {}) })), ...(more ? { more } : {}) };
}

/** The targets the project times its tickets by, from its newest tickets: Jira lists them nowhere else. */
async function targetsPart(r: UsesRead): Promise<Held> {
  const found = await fetchJson<{ readonly issues?: readonly { readonly key: string }[] }>(r.ctx, `${r.base}/rest/api/3/search/jql`, { method: 'POST', headers: r.headers, body: JSON.stringify({ jql: `project = ${r.project.id} ORDER BY created DESC`, fields: ['key'], maxResults: TARGET_TICKETS }), expected: REFUSED });
  const names = new Map<string, UseThing>();
  for (const i of found.issues ?? []) {
    const { list } = await pages<{ readonly id: string; readonly name: string }>(r, `/rest/servicedeskapi/request/${encodeURIComponent(i.key)}/sla`, DESK).catch((err: unknown) => {
      // A ticket that is no request has no targets.
      if (err instanceof HttpError && err.status === 404) return { list: [] };
      throw err;
    });
    for (const x of list) names.set(x.name, { id: cut(String(x.id)), name: cut(x.name) });
  }
  return { things: [...names.values()] };
}

/** The reach that opens a part Jira refused. */
const REACH: Readonly<Record<UsePartName, string>> = {
  workflows: 'Administer projects, on this project',
  fields: 'Browse projects, on this project',
  filters: 'Browse projects, on this project',
  sprints: 'Browse projects, on this project',
  automations: 'Administer Jira',
  'add-ons': 'Administer Jira',
  'request types': 'Service Desk Team, on this project',
  queues: 'Service Desk Team, on this project',
  targets: 'Service Desk Team, on this project',
  approvals: 'Administer projects, on this project',
};

/** What the project's team uses in Jira, beside the boards and dashboards its setup holds already. */
export async function readJiraUses(given: ConnectorContext<JiraSource>, { boards, dashboards }: Pick<TrackerSetup, 'boards' | 'dashboards'>, ms = USES_MS): Promise<TrackerUses> {
  const time = AbortSignal.timeout(ms);
  const site = jiraSite(given);
  const ctx = { ...site, signal: AbortSignal.any([given.signal, time]) };
  const base = ctx.config.url.replace(/\/$/, '');
  const headers = await jiraHeaders(ctx, ctx.config);
  const p = await fetchJson<{ readonly id: string; readonly key: string; readonly name: string; readonly projectTypeKey?: string }>(ctx, `${base}/rest/api/3/project/${encodeURIComponent(ctx.config.project)}`, { headers });
  const r: UsesRead = { ctx, base, headers, project: { id: String(p.id), key: p.key, name: p.name } };
  const parts: UsePart[] = [];

  /** Reads one part and keeps it; a part Jira refused, or the time ran out on, says so. */
  const part = async <H extends Held>(name: UsePartName, read: () => Promise<H>): Promise<H | undefined> => {
    try {
      const h = await read();
      parts.push({ part: name, things: [...h.things], ...(h.more ? { more: h.more } : {}), ...(h.unread ? { unread: h.unread } : {}) });
      return h;
    } catch (err) {
      if (given.signal.aborted) throw err;
      const late = time.aborted;
      const why = late ? 'Jira took too long to answer; the next read tries again.' : err instanceof HttpError ? `Jira answered ${err.status} to the mirror's sign-in.` : (err as Error).message;
      ctx.log.warn('jira uses part not read', { part: name, error: (err as Error).message.slice(0, 300) });
      parts.push({ part: name, things: [], unread: { why: why.slice(0, 500), reach: late ? 'Nothing more: it is read again within a day' : REACH[name] } });
      return undefined;
    }
  };

  // Its workflows are read once, for their moves, their approvals, and the add-ons their steps call.
  const flows = readWorkflows(r);
  flows.catch(() => undefined);
  await part('workflows', async () => workflowsPart(await flows));
  let fields: readonly JiraField[] = [];
  const held = await part('fields', async () => {
    const all = await pages<JiraField>(r, `/rest/api/3/field/search?type=custom&projectIds=${encodeURIComponent(r.project.id)}`);
    fields = all.list;
    return fieldsPart(r, all.list, all.more);
  });
  await part('filters', () => filtersPart(r, boards));
  await part('sprints', () => sprintsPart(r, boards));
  await part('automations', () => automationsPart(r));
  await part('add-ons', async () => addonsPart(r, { fields, counts: new Map((held?.things ?? []).map((f) => [f.id, f.count ?? 0])), tiles: tilesOf(r, dashboards), workflows: (await flows.catch(() => undefined))?.list ?? [] }));
  if (p.projectTypeKey === 'service_desk') {
    await part('request types', () => deskPart(r, 'requesttype'));
    await part('queues', () => deskPart(r, 'queue'));
    await part('targets', () => targetsPart(r));
    await part('approvals', async () => approvalsPart(await flows));
  }
  ctx.log.info('jira uses read', { project: ctx.config.project, parts: Object.fromEntries(parts.map((x) => [x.part, x.things.length])), unread: parts.filter((x) => x.unread).map((x) => x.part) });
  return { read: ctx.now().toISOString(), parts };
}
