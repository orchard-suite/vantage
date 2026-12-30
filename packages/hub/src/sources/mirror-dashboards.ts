/**
 * A tracker's dashboards in the mirror's space (VAN-3175 point 7,
 * VAN-5058). Each shared dashboard with a tile on the project is a
 * dashboard of the space, its tiles panels (`mirror-tiles.ts`) in the
 * tracker's order, and the filter behind a tile is a saved query shared in
 * the space (VAN-3042). The mirror finds what it made by its `origin`,
 * writes only what changed, and takes away what the tracker no longer
 * has once it read the whole list; a dashboard or a query a person made is
 * never touched. A dashboard keeps its address when its name changes.
 * What does not come across is a line of the mirror's setup.
 */
import { SETUP_DASHBOARDS_MAX, type SetupDashboard, type SetupDashboards, type SetupFilter } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { checkWidget, slugOf, type DashboardText, type DashboardWidget } from '../dashboards/model.ts';
import { deleteDashboard, freeSlug, insertDashboard, updateDashboard } from '../dashboards/repo.ts';
import { dropMirrored, keepMirrored } from '../tracking/saved-mirrored.ts';
import type { MirrorRow } from './mirror.ts';
import { filterRead, tilePanel, tileTitle, widthOf, type FilterRead, type TilePlace } from './mirror-tiles.ts';

const DASHBOARD = 'jira:dashboard:';
const FILTER = 'jira:filter:';
/** The most panels one dashboard draws. */
const PANELS_MAX = 40;

/** Said on every mirror whose tracker's dashboards were read: no sign-in finds a private one. */
export const PRIVATE_LINE = "dashboards: one its owner keeps private is in no list Jira gives, an admin's sign-in included; ask its owner to share it, and the next day's read brings it";

/** What one dashboard came to: whether every tile came across just as it was, and a line for each thing that did not. */
export interface DashboardOutcome {
  readonly name: string;
  readonly answer: 'comes across' | 'comes across in part' | 'no answer yet';
  readonly lines: readonly string[];
}

/** What the tracker's dashboards came to, and each filter behind a tile that is a saved query here, by its id: what it leaves out, if anything. */
export interface DashboardsOutcome {
  readonly dashboards: readonly DashboardOutcome[];
  readonly saved: ReadonlyMap<string, string | undefined>;
}

/** Each filter as a query, by its id, and the slug of the saved query it is kept as. */
type Queries = ReadonlyMap<string, { readonly filter: SetupFilter; readonly read: FilterRead; readonly saved: string | undefined }>;

/** One dashboard's text, and a line for each thing about it that did not come across. */
function drawn(d: SetupDashboard, queries: Queries, at: TilePlace): { readonly text: DashboardText | undefined; readonly lines: string[]; readonly outcome: DashboardOutcome } {
  const said: string[] = [];
  const say = (what: string): number => said.push(what);
  if (d.ownerGone) say('its owner has left Jira, so nobody there keeps it; name who keeps it here');
  const widgets: DashboardWidget[] = [];
  const partial: string[] = [];
  const width = widthOf(d.tiles);
  let over = d.more ?? 0;
  for (const t of [...d.tiles].sort((a, b) => a.row - b.row || a.column - b.column)) {
    const q = t.filter === undefined ? undefined : queries.get(t.filter);
    const title = tileTitle(t, q?.filter);
    const r = tilePanel(t, q?.filter, q?.read, q?.saved, at);
    if ('problem' in r) {
      say(`tile ${title} does not come across: ${r.problem}`);
      continue;
    }
    if (widgets.length === PANELS_MAX) {
      over++;
      continue;
    }
    widgets.push(checkWidget({ kind: 'panel', title: r.title, ...(r.subtitle ? { subtitle: r.subtitle } : {}), width, source: r.panel.source, view: r.panel.view }));
    if (r.partial) partial.push(title);
    if (r.dropped.length) say(`tile ${title} leaves out the columns ${r.dropped.join(', ')}, which the mirror does not carry`);
  }
  if (partial.length) say(`${partial.join(', ')} showed other projects too, and ${partial.length === 1 ? 'shows' : 'show'} ${at.jql.project}'s part here`);
  if (over) say(`${over} more tiles than a dashboard holds did not come across`);
  const notes = [...said];
  if (!widgets.length) say('none of its tiles come across, so it makes no dashboard');
  // An owner who left takes nothing off the dashboard itself.
  const whole = said.length === (d.ownerGone ? 1 : 0);
  return { text: widgets.length ? { name: d.name.slice(0, 120), widgets } : undefined, lines: said.map((l) => `dashboard ${d.name}: ${l}`), outcome: { name: d.name, answer: !widgets.length ? 'no answer yet' : whole ? 'comes across' : 'comes across in part', lines: notes } };
}

/** Who a saved query the mirror makes belongs to: who started the mirror, else the space's owner. */
async function keeperOf(db: Db, m: MirrorRow): Promise<string | undefined> {
  return (await maybe<{ id: string }>(db, 'select u.id from users u where u.id = coalesce($1, (select owner_user_id from workspaces where id = $2))', [m.started_by, m.workspace_id]))?.id;
}

interface Held {
  readonly id: string;
  readonly origin: string;
  readonly slug: string;
  readonly name: string;
  readonly widgets: readonly DashboardWidget[];
}

/** Makes the space's dashboards match the tracker's shared ones; answers what did not come across. */
export async function mirrorDashboards(ctx: AppContext, m: MirrorRow, space: string, given: SetupDashboards, at: TilePlace): Promise<{ readonly made: number; readonly changed: number; readonly lines: readonly string[] } & DashboardsOutcome> {
  const lines: string[] = [];
  const dashboards: DashboardOutcome[] = [];
  const savedAs = new Map<string, string | undefined>();
  let made = 0;
  let changed = 0;
  await ctx.db.transaction(async (tx) => {
    const keeper = await keeperOf(tx, m);
    const queries = new Map<string, { filter: SetupFilter; read: FilterRead; saved: string | undefined }>();
    const used = new Set(given.list.flatMap((d) => d.tiles.flatMap((t) => (t.filter ? [t.filter] : []))));
    for (const filter of given.filters.filter((f) => used.has(f.id))) {
      const read = filterRead(filter, at);
      let saved: string | undefined;
      if (!('problem' in read)) {
        const text = [at.items, read.query, `sort: ${read.sort}`].filter(Boolean).join(' ');
        saved = keeper && (await keepMirrored(tx, { orgId: m.org_id, workspaceId: m.workspace_id, origin: `${FILTER}${filter.id}`, slug: `${space.slice(0, 15)}-${slugOf(filter.name)}`, name: filter.name.trim() || filter.id, text, owner: keeper }));
        if (read.order) lines.push(`filter ${filter.name}: orders by ${read.order}, which the hub does not; its lists read newest change first`);
      }
      if (saved && !('problem' in read)) savedAs.set(filter.id, read.partial ? `it shows ${at.jql.project}'s part alone` : read.order ? `it orders by ${read.order} in the tracker, and by newest change here` : undefined);
      queries.set(filter.id, { filter, read, saved });
    }
    const held = new Map((await tx.query<Held>('select id, origin, slug, name, widgets from dashboards where workspace_id = $1 and starts_with(origin, $2)', [m.workspace_id, DASHBOARD])).map((h) => [h.origin, h]));
    const kept = new Set<string>();
    for (const d of given.list.slice(0, SETUP_DASHBOARDS_MAX)) {
      const r = drawn(d, queries, at);
      lines.push(...r.lines);
      dashboards.push(r.outcome);
      if (!r.text) continue;
      const origin = `${DASHBOARD}${d.id}`;
      kept.add(origin);
      const had = held.get(origin);
      if (!had) {
        const row = await insertDashboard(tx, { orgId: m.org_id, workspaceId: m.workspace_id, slug: await freeSlug(tx, m.workspace_id, slugOf(d.name)), by: null }, r.text);
        await tx.query('update dashboards set origin = $2 where id = $1', [row.id, origin]);
        made++;
      } else if (had.name !== r.text.name || !Bun.deepEquals(had.widgets, r.text.widgets)) {
        await updateDashboard(tx, had.id, r.text);
        changed++;
      }
    }
    // Only a list read whole says one is gone; one still listed whose tiles all stopped coming across goes too.
    const listed = new Set(given.list.map((d) => `${DASHBOARD}${d.id}`));
    for (const h of held.values()) {
      if (kept.has(h.origin) || (given.unread && !listed.has(h.origin))) continue;
      await deleteDashboard(tx, h.id);
      await tx.query("delete from bundle_members where kind = 'dashboard' and workspace_id = $1 and target = $2", [m.workspace_id, h.slug]);
      changed++;
    }
    if (!given.unread) await dropMirrored(tx, m.workspace_id, FILTER, [...queries].flatMap(([id, q]) => (q.saved ? [`${FILTER}${id}`] : [])));
  });
  lines.push(PRIVATE_LINE);
  if (given.unread) lines.push(`dashboards: ${given.unread}`);
  ctx.log.info('mirror.dashboards.kept', { workspaceId: m.workspace_id, read: given.list.length, made, changed, lines: lines.length, ...(given.unread ? { unread: given.unread } : {}) });
  return { made, changed, lines, dashboards, saved: savedAs };
}
