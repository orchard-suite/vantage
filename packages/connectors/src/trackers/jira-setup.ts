/**
 * Reads a Jira project's setup for its mirror (VAN-3052): the statuses
 * each issue type's workflow holds, with the category Jira files each in,
 * the moves each workflow allows (`jira-workflows.ts`), the fields each type
 * needs as a ticket is made (`jira-asks.ts`), every board on the
 * project with its columns, their limits, and its filter's JQL, every
 * version with its dates and whether it was released or archived, every
 * component with whom it gives new tickets to, the
 * shared dashboards that show it (`jira-dashboards.ts`), and the custom
 * fields the run reads by id and name. A board whose filter this
 * account may not read keeps its columns and says why its filter is
 * missing, and workflows, versions, or components it may not read are said, never a
 * failed setup. It reads only.
 */
import { fetchJson, HttpError, type ConnectorContext } from '../connector.ts';
import { jiraHeaders, jiraSite } from '../connectors/jira/client.ts';
import { readDeskSetup } from './jira-desk.ts';
import { jiraAutomations } from './jira-rules.ts';
import { atlassianPerson, type AtlassianUser, type JiraSource } from './jira.ts';
import type { ExtraFields } from './jira-fields.ts';
import { fieldFacts, readCreates } from './jira-asks.ts';
import { jiraDashboards } from './jira-dashboards.ts';
import { readJiraWorkflows } from './jira-workflows.ts';
import { SETUP_BOARDS_MAX, SETUP_COLUMNS_MAX, SETUP_COMPONENTS_MAX, SETUP_FIELDS_MAX, SETUP_VERSIONS_MAX, VERSION_DESCRIPTION_MAX, type SetupBoard, type SetupComponent, type SetupStatus, type SetupVersion, type TrackerSetup } from './setup.ts';

interface JiraTypeStatuses {
  readonly id: string;
  readonly name: string;
  readonly statuses: readonly { readonly id: string; readonly name: string; readonly statusCategory?: { readonly key?: string } }[];
}

interface JiraBoardPage {
  readonly values: readonly { readonly id: number; readonly name: string; readonly type?: string }[];
  readonly isLast?: boolean;
}

interface JiraBoardConfig {
  readonly filter?: { readonly id?: string };
  readonly columnConfig?: { readonly columns?: readonly { readonly name: string; readonly statuses?: readonly { readonly id: string }[]; readonly max?: number }[] };
}

interface JiraVersion {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly startDate?: string;
  readonly releaseDate?: string;
  readonly released?: boolean;
  readonly archived?: boolean;
}

interface JiraComponent {
  readonly id: string;
  readonly name: string;
  readonly assigneeType?: string;
  readonly assignee?: AtlassianUser;
  readonly isAssigneeTypeValid?: boolean;
}

/** Jira's status categories, as the class each is. */
const CLASS: Readonly<Record<string, SetupStatus['class']>> = { new: 'not-started', indeterminate: 'in-progress', done: 'done' };

/** The project's statuses, once each, with every issue type whose workflow holds it. */
function statusesOf(types: readonly JiraTypeStatuses[]): SetupStatus[] {
  const out = new Map<string, { id: string; name: string; class: SetupStatus['class']; types: string[] }>();
  for (const t of types) {
    for (const s of t.statuses) {
      const had = out.get(s.id);
      if (had) {
        if (!had.types.includes(t.name)) had.types.push(t.name);
        continue;
      }
      out.set(s.id, { id: s.id, name: s.name, class: CLASS[s.statusCategory?.key ?? ''] ?? 'not-started', types: [t.name] });
    }
  }
  return [...out.values()];
}

/** Why a read was refused, in a few words. */
const refusal = (err: unknown): string => (err instanceof HttpError ? `Jira answered ${err.status}` : (err as Error).message).slice(0, 300);

async function boardOf(ctx: ConnectorContext<JiraSource>, base: string, h: Record<string, string>, b: JiraBoardPage['values'][number]): Promise<SetupBoard> {
  const config = await fetchJson<JiraBoardConfig>(ctx, `${base}/rest/agile/1.0/board/${b.id}/configuration`, { headers: h });
  const columns = (config.columnConfig?.columns ?? []).slice(0, SETUP_COLUMNS_MAX).map((c) => ({ name: c.name, statuses: (c.statuses ?? []).map((s) => String(s.id)), ...(c.max !== undefined && c.max > 0 ? { max: c.max } : {}) }));
  const board = { id: String(b.id), name: b.name, type: b.type ?? 'kanban', columns };
  const filterId = config.filter?.id;
  if (!filterId) return { ...board, unread: 'it names no filter' };
  try {
    const f = await fetchJson<{ jql?: string }>(ctx, `${base}/rest/api/3/filter/${encodeURIComponent(filterId)}`, { headers: h, expected: [400, 403, 404] });
    return f.jql ? { ...board, filter: f.jql.slice(0, 4000) } : { ...board, unread: 'its filter has no query' };
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    return { ...board, unread: `its filter could not be read: ${refusal(err)}` };
  }
}

function versionOf(v: JiraVersion): SetupVersion {
  const description = v.description?.trim().slice(0, VERSION_DESCRIPTION_MAX);
  return { id: String(v.id), name: v.name.slice(0, 300), ...(description ? { description } : {}), ...(v.startDate ? { start: v.startDate.slice(0, 10) } : {}), ...(v.releaseDate ? { date: v.releaseDate.slice(0, 10) } : {}), released: v.released === true, archived: v.archived === true };
}

/** The project's versions, in Jira's own order. A project with more than a setup carries keeps its newest. */
async function versionsOf(ctx: ConnectorContext<JiraSource>, base: string, h: Record<string, string>, project: string): Promise<NonNullable<TrackerSetup['versions']>> {
  try {
    const all = await fetchJson<JiraVersion[]>(ctx, `${base}/rest/api/3/project/${project}/versions`, { headers: h, expected: [400, 401, 403, 404] });
    if (all.length <= SETUP_VERSIONS_MAX) return { list: all.map(versionOf) };
    const newest = new Set([...all].sort((a, b) => Number(b.id) - Number(a.id)).slice(0, SETUP_VERSIONS_MAX).map((v) => v.id));
    return { list: all.filter((v) => newest.has(v.id)).map(versionOf), unread: `the project has ${all.length} versions, and only the newest ${SETUP_VERSIONS_MAX} come across` };
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    return { list: [], unread: `they could not be read: ${refusal(err)}` };
  }
}

/** The ways a component names a person of its own; with any other, the project decides or nobody gets the ticket. */
const OWN_ASSIGNEE: ReadonlySet<string> = new Set(['COMPONENT_LEAD', 'PROJECT_LEAD']);

function componentOf(c: JiraComponent): SetupComponent {
  const assignee = OWN_ASSIGNEE.has(c.assigneeType ?? '') && c.isAssigneeTypeValid !== false ? atlassianPerson(c.assignee) : undefined;
  return { id: String(c.id), name: c.name.slice(0, 300), ...(assignee ? { assignee } : {}) };
}

/** The project's components, each with whom it gives new tickets to. */
async function componentsOf(ctx: ConnectorContext<JiraSource>, base: string, h: Record<string, string>, project: string): Promise<NonNullable<TrackerSetup['components']>> {
  try {
    const all = await fetchJson<JiraComponent[]>(ctx, `${base}/rest/api/3/project/${project}/components`, { headers: h, expected: [400, 401, 403, 404] });
    const list = all.slice(0, SETUP_COMPONENTS_MAX).map(componentOf);
    return all.length <= SETUP_COMPONENTS_MAX ? { list } : { list, unread: `the project has ${all.length} components, and only the first ${SETUP_COMPONENTS_MAX} come across` };
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    return { list: [], unread: `they could not be read: ${refusal(err)}` };
  }
}

/** The project's statuses, workflows, boards, components, versions, automation rules, and the shared dashboards that show it; `fresh` reads the dashboards again however new the last read is. */
export async function readJiraSetup(given: ConnectorContext<JiraSource>, extra?: ExtraFields, fresh = false): Promise<TrackerSetup> {
  const ctx = jiraSite(given);
  const base = ctx.config.url.replace(/\/$/, '');
  const h = await jiraHeaders(ctx, ctx.config);
  const project = encodeURIComponent(ctx.config.project);
  const types = await fetchJson<JiraTypeStatuses[]>(ctx, `${base}/rest/api/3/project/${project}/statuses`, { headers: h });
  const statuses = statusesOf(types);
  const facts = fieldFacts(extra);
  const { creates, unread: createsUnread } = await readCreates({ ctx, base, h, project }, types, facts, refusal);
  const { workflows, unread } = await readJiraWorkflows(ctx, base, h, types, facts);
  const listed: JiraBoardPage['values'][number][] = [];
  for (let at = 0; listed.length < SETUP_BOARDS_MAX; ) {
    const page = await fetchJson<JiraBoardPage>(ctx, `${base}/rest/agile/1.0/board?projectKeyOrId=${project}&startAt=${at}&maxResults=50`, { headers: h });
    listed.push(...page.values);
    at += page.values.length;
    if (page.isLast !== false || !page.values.length) break;
  }
  const boards: SetupBoard[] = [];
  for (const b of listed.slice(0, SETUP_BOARDS_MAX)) boards.push(await boardOf(ctx, base, h, b));
  const versions = await versionsOf(ctx, base, h, project);
  const components = await componentsOf(ctx, base, h, project);
  const automations = await jiraAutomations(ctx, base, h, statuses, new Map(types.flatMap((t) => (t.id ? [[t.id, t.name] as const] : []))));
  const dashboards = await jiraDashboards(given, fresh);
  const desk = extra?.desk ? await readDeskSetup(given, extra.desk, new Map(types.map((t) => [String(t.id), t.name]))) : undefined;
  // The custom fields the run already resolved, so a filter that names one by its name finds the field the mapping names by its id.
  const fields = (extra?.read ?? []).filter((f) => f.id.startsWith('customfield_')).slice(0, SETUP_FIELDS_MAX).map((f) => ({ id: f.id, name: f.name.slice(0, 300), ...(f.type === 'array' ? { several: true as const } : {}) }));
  ctx.log.info('jira setup read', { project: ctx.config.project, statuses: statuses.length, workflows: workflows?.length ?? 0, ...(unread ? { workflowsUnread: unread } : {}), ...(createsUnread ? { createsUnread } : {}), boards: boards.length, fields: fields.length, versions: versions.list.length, ...(versions.unread ? { versionsUnread: versions.unread } : {}), components: components.list.length, ...(components.unread ? { componentsUnread: components.unread } : {}), dashboards: dashboards.list.length, rules: automations.list.length, ...(desk ? { requestTypes: desk.types.length, queues: desk.queues.length, targets: desk.targets.length } : {}), ...(automations.unread ? { rulesUnread: automations.unread } : {}) });
  return { statuses, ...(workflows ? { workflows } : {}), ...(unread ? { workflows_unread: unread } : {}), ...(creates ? { creates } : {}), ...(createsUnread ? { creates_unread: createsUnread } : {}), boards, versions, components, dashboards, automations, ...(desk ? { desk } : {}), ...(fields.length ? { fields } : {}) };
}
