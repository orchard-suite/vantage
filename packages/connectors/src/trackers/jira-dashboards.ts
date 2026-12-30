/**
 * Reads a Jira site's shared dashboards for a project's mirror (VAN-3175
 * point 7): every dashboard shared with someone, its tiles, each tile's
 * settings, and the filter behind it. A dashboard is kept when a tile
 * shows the project, by itself or through a filter that names it. A
 * dashboard its owner keeps private is in no answer Jira gives another
 * account, an admin's included. A dashboard, a tile, or a filter this
 * account may not read says why, never a failed setup.
 *
 * A read costs a call for each tile, so a mirror reads its dashboards once
 * a day and sends what it read last with every setup between.
 */
import { fetchJson, HttpError, type ConnectorContext } from '../connector.ts';
import { jiraHeaders, jiraSite } from '../connectors/jira/client.ts';
import { DASHBOARD_TILES_MAX, SETUP_DASHBOARDS_MAX, SetupDashboardsSchema, TILE_SETTINGS, type SetupDashboard, type SetupDashboards, type SetupFilter, type SetupTile } from './dashboards.ts';
import type { JiraSource } from './jira.ts';

interface JiraDashboard {
  readonly id: string;
  readonly name: string;
  readonly owner?: { readonly accountId?: string; readonly active?: boolean } | null;
  readonly sharePermissions?: readonly unknown[];
}

interface JiraGadget {
  readonly id: number | string;
  readonly title?: string;
  readonly moduleKey?: string;
  readonly uri?: string;
  readonly position?: { readonly row?: number; readonly column?: number };
}

type Read = { readonly ctx: ConnectorContext<JiraSource>; readonly base: string; readonly h: Record<string, string> };

const REFUSED = [400, 401, 403, 404];
const PAGE = 100;
/** Hours a read stands before the next. */
const EVERY_HOURS = 24;
const KEPT = 'jira-mirror:dashboards';

const refusal = (err: unknown): string => (err instanceof HttpError ? `Jira answered ${err.status}` : (err as Error).message).slice(0, 300);
const ask = <T>(r: Read, path: string): Promise<T> => fetchJson<T>(r.ctx, `${r.base}/rest/api/3/${path}`, { headers: r.h, expected: REFUSED });

/** The module a tile is, such as com.atlassian.jira.gadgets:pie-chart-gadget, from its key or the address of its older form. */
export function tileKind(g: Pick<JiraGadget, 'moduleKey' | 'uri'>): string {
  const said = g.moduleKey ?? g.uri ?? '';
  return (/[\w.-]+\.[\w.-]+:[\w.-]+/.exec(said)?.[0] ?? said).slice(0, 300) || 'unknown';
}

/** What a tile shows, from its settings: a filter or a whole project, by id. A setting in a shape not known here names neither. */
export function tileShows(config: Readonly<Record<string, unknown>>): { readonly filter?: string; readonly project?: string } {
  const said = (key: string): string => (typeof config[key] === 'string' || typeof config[key] === 'number' ? String(config[key]).trim() : '');
  const type = said('type').toLowerCase();
  const either = [said('projectOrFilterId'), said('filterId'), said('id')].map((v) => /^(filter|project)-(\d+)$/.exec(v)).find((m) => m);
  if (either) return either[1] === 'filter' ? { filter: either[2]! } : { project: either[2]! };
  const plain = (key: string): string | undefined => /^\d+$/.exec(said(key))?.[0];
  const filter = plain('filterId') ?? (type === 'filter' ? plain('id') : undefined);
  if (filter) return { filter };
  const project = plain('projectId') ?? (type === 'project' ? plain('id') : undefined);
  return project ? { project } : {};
}

/** Whether a filter names the project, by its key, its id, or its name. */
export function namesProject(jql: string, p: { readonly key: string; readonly id: string; readonly name: string }): boolean {
  const mine = new Set([p.id, p.key, p.name].map((x) => x.toLowerCase()));
  for (const m of jql.matchAll(/\bproject\s*(?:=|\bin\b)\s*(\([^)]*\)|"[^"]*"|'[^']*'|[^\s()]+)/gi)) {
    const said = m[1]!.replace(/^\(|\)$/g, '').match(/"[^"]*"|'[^']*'|[^,]+/g) ?? [];
    if (said.some((v) => mine.has(v.trim().replace(/^["']|["']$/g, '').toLowerCase()))) return true;
  }
  return false;
}

async function tileOf(r: Read, dashboard: string, g: JiraGadget): Promise<SetupTile> {
  const tile = { id: String(g.id), title: (g.title ?? '').trim().slice(0, 300), kind: tileKind(g), row: g.position?.row ?? 0, column: g.position?.column ?? 0 };
  try {
    const { value } = await ask<{ readonly value?: unknown }>(r, `dashboard/${encodeURIComponent(dashboard)}/items/${encodeURIComponent(tile.id)}/properties/config`);
    const config = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    const settings = Object.fromEntries(TILE_SETTINGS.flatMap((k) => (['string', 'number', 'boolean'].includes(typeof config[k]) ? [[k, String(config[k]).slice(0, 2000)]] : [])));
    return { ...tile, ...tileShows(config), ...(Object.keys(settings).length ? { settings } : {}) };
  } catch (err) {
    if (r.ctx.signal.aborted) throw err;
    return { ...tile, unread: err instanceof HttpError && err.status === 404 ? 'Jira keeps no settings for it' : refusal(err) };
  }
}

/** Every dashboard this account finds that is shared with someone. */
async function sharedDashboards(r: Read): Promise<{ readonly list: readonly JiraDashboard[]; readonly more: boolean }> {
  const list: JiraDashboard[] = [];
  for (let at = 0; ; ) {
    const page = await ask<{ readonly values: readonly JiraDashboard[]; readonly isLast?: boolean }>(r, `dashboard/search?expand=owner,sharePermissions&startAt=${at}&maxResults=${PAGE}`);
    // One its owner shares with nobody is this account's own.
    list.push(...page.values.filter((d) => d.sharePermissions?.length !== 0));
    at += page.values.length;
    const last = page.isLast !== false || !page.values.length;
    if (last || list.length > SETUP_DASHBOARDS_MAX) return { list: list.slice(0, SETUP_DASHBOARDS_MAX), more: list.length > SETUP_DASHBOARDS_MAX || !last };
  }
}

/** The shared dashboards with a tile on the project, and the filters behind their tiles. */
export async function readJiraDashboards(given: ConnectorContext<JiraSource>): Promise<SetupDashboards> {
  const ctx = jiraSite(given);
  const r: Read = { ctx, base: ctx.config.url.replace(/\/$/, ''), h: await jiraHeaders(ctx, ctx.config) };
  const own = await ask<{ readonly id: string | number; readonly name: string }>(r, `project/${encodeURIComponent(ctx.config.project)}`);
  const project = { key: ctx.config.project, id: String(own.id), name: own.name.slice(0, 300) };
  const filters = new Map<string, Promise<SetupFilter>>();
  const filterOf = (id: string): Promise<SetupFilter> => {
    const read = filters.get(id) ?? ask<{ readonly name?: string; readonly jql?: string }>(r, `filter/${id}`).then(
      (f): SetupFilter => ({ id, name: (f.name ?? id).slice(0, 300), ...(f.jql === undefined ? { unread: 'Jira gave no query for it' } : f.jql.length > 10_000 ? { unread: 'its query is longer than a mirror reads' } : { jql: f.jql }) }),
      (err: unknown): SetupFilter => {
        if (ctx.signal.aborted) throw err;
        return { id, name: id, unread: refusal(err) };
      },
    );
    filters.set(id, read);
    return read;
  };
  const found = await sharedDashboards(r);
  const list: SetupDashboard[] = [];
  const used = new Map<string, SetupFilter>();
  const refused: string[] = [];
  for (const d of found.list) {
    let gadgets: readonly JiraGadget[];
    try {
      gadgets = (await ask<{ readonly gadgets?: readonly JiraGadget[] }>(r, `dashboard/${encodeURIComponent(d.id)}/gadget`)).gadgets ?? [];
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      refused.push(`${d.name.slice(0, 60)} (${refusal(err)})`);
      continue;
    }
    const tiles: SetupTile[] = [];
    for (const g of gadgets.slice(0, DASHBOARD_TILES_MAX)) tiles.push(await tileOf(r, d.id, g));
    const behind = await Promise.all([...new Set(tiles.flatMap((t) => (t.filter ? [t.filter] : [])))].map(filterOf));
    if (!tiles.some((t) => t.project === project.id) && !behind.some((f) => f.jql !== undefined && namesProject(f.jql, project))) continue;
    for (const f of behind) used.set(f.id, f);
    list.push({ id: String(d.id), name: d.name.trim().slice(0, 300) || String(d.id), ...(!d.owner || d.owner.active === false ? { ownerGone: true as const } : {}), tiles, ...(gadgets.length > DASHBOARD_TILES_MAX ? { more: gadgets.length - DASHBOARD_TILES_MAX } : {}) });
  }
  const unread = [...(found.more ? [`only the first ${SETUP_DASHBOARDS_MAX} dashboards were opened`] : []), ...(refused.length ? [`these did not open: ${refused.join(', ')}`] : [])].join('; ').slice(0, 500);
  ctx.log.info('jira dashboards read', { project: project.key, shared: found.list.length, kept: list.length, tiles: list.reduce((n, d) => n + d.tiles.length, 0), filters: used.size, refused: refused.length });
  return { project: { id: project.id, name: project.name }, list, filters: [...used.values()], ...(unread ? { unread } : {}) };
}

/**
 * The dashboards a setup carries: read when the last read is a day old or
 * every ticket is read again, else what that read found. A read that fails
 * sends what the last one found and says so, and the next run reads again.
 */
export async function jiraDashboards(ctx: ConnectorContext<JiraSource>, fresh: boolean): Promise<SetupDashboards> {
  const kept = ctx.kept?.get(KEPT) as { readonly at?: unknown; readonly read?: unknown } | undefined;
  const last = SetupDashboardsSchema.safeParse(kept?.read);
  const at = typeof kept?.at === 'string' ? Date.parse(kept.at) : NaN;
  if (!fresh && last.success && ctx.now().getTime() - at < EVERY_HOURS * 3_600_000) return last.data;
  try {
    const read = await readJiraDashboards(ctx);
    ctx.kept?.set(KEPT, { at: ctx.now().toISOString(), read });
    return read;
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    const why = `they could not be read: ${refusal(err)}`;
    ctx.log.warn('jira dashboards not read', { error: (err as Error).message });
    return last.success ? { ...last.data, unread: why } : { project: { id: ctx.config.project, name: ctx.config.project }, list: [], filters: [], unread: why };
  }
}

/** Keeps the last read through a run that reads no setup. */
export const holdDashboards = (ctx: Pick<ConnectorContext<JiraSource>, 'kept'>): void => void ctx.kept?.get(KEPT);
