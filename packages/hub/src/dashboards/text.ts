/**
 * A dashboard as text (VAN-5002): `<workspace>/dashboards` lists a
 * workspace's dashboards, and `<workspace>/dashboards/<slug>` is one, read
 * as its YAML and changed with the five verbs. A write of empty text
 * removes it. Its outline says what each widget shows, in order.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { mayChangeDashboards } from './write.ts';
import { requireWorkspace, type AccessibleWorkspace } from '../authz.ts';
import type { ChangeResult } from '../text/change.ts';
import type { TextThing } from '../text/things.ts';
import { WIDGETS } from '../widgets/kinds.ts';
import { panelWords } from '../widgets/panel/words.ts';
import { DASHBOARDS, OVERVIEW, dashboardText, parseDashboardText } from './model.ts';
import { dashboardsIn } from './repo.ts';
import { dashboardAddress, dashboardHref, dashboardVersion, hubOverviewRow, openDashboard, saveDashboard } from './write.ts';
import { kindsIn } from '../tracking/kinds.ts';

const link = (ctx: AppContext, ws: Pick<AccessibleWorkspace, 'slug' | 'kind' | 'through'>, slug: string): string => `${ctx.config.PUBLIC_URL}${dashboardHref(ws, slug)}`;

export async function dashboardThing(ctx: AppContext, p: Principal, workspace: string, slug: string): Promise<TextThing> {
  const { ws, row } = await openDashboard(ctx, p, workspace, slug);
  return { address: dashboardAddress(ws.slug, row.slug), version: dashboardVersion(row), text: dashboardText({ ...row, ...row.filters }), kind: 'yaml', link: link(ctx, ws, row.slug) };
}

/** A workspace's dashboards, its Overview first, each with its widgets counted, and who changes them. */
export async function dashboardsText(ctx: AppContext, p: Principal, workspace: string): Promise<string> {
  const ws = await requireWorkspace(ctx.db, p, workspace, 'viewer');
  const saved = await dashboardsIn(ctx.dbRead, [ws.id]);
  const overview = saved.find((r) => r.slug === OVERVIEW) ?? hubOverviewRow(ws, await kindsIn(ctx.db, p.orgId, [ws.id]));
  const rows = [overview, ...saved.filter((r) => r.slug !== OVERVIEW)];
  const who = mayChangeDashboards(p, ws) ? 'you change them' : `only its owner changes them; a member hides one or copies it (POST /api/v1/dashboards/${ws.slug}/<slug>/copy)`;
  const head = `${ws.slug}/${DASHBOARDS}: ${rows.length} dashboard${rows.length === 1 ? '' : 's'} in ${ws.name}, its Overview first; ${who}`;
  const line = (r: (typeof rows)[number]): string => `- ${dashboardAddress(ws.slug, r.slug)}: ${r.name}, ${r.widgets.length} widget${r.widgets.length === 1 ? '' : 's'}${r.id ? '' : ", the hub's layout"}  ${link(ctx, ws, r.slug)}`;
  return [head, ...rows.map(line), `A write to ${ws.slug}/${DASHBOARDS}/<slug> with a name and widgets makes one (guide#dashboards).`].join('\n');
}

/** One dashboard's outline: its name and link, then each widget in order with what its size shows. */
export async function dashboardOutline(ctx: AppContext, p: Principal, workspace: string, slug: string): Promise<string> {
  const { ws, row, hub } = await openDashboard(ctx, p, workspace, slug);
  const who = mayChangeDashboards(p, ws) ? 'yours to change' : `${ws.name}'s, its owner changes it`;
  const laid = hub ? "  the hub's layout until a write saves it" : '';
  return [`${dashboardAddress(ws.slug, row.slug)}: ${row.name}  ${who}${laid}  version ${dashboardVersion(row)}  ${link(ctx, ws, row.slug)}`, ...row.widgets.map((w, i) => `${i + 1}. ${w.panel ? `panel (${w.width}): ${w.title ? `${w.title}, ` : ''}${panelWords(w.panel)}` : `${w.kind}${w.ref ? ` ${w.ref}` : ''} (${w.size}): ${w.title ?? WIDGETS[w.kind].name}, ${WIDGETS[w.kind].shows[w.size] ?? ''}`}`)].join('\n');
}

/** A write to a dashboard's address: its whole text, or none to remove it. */
export async function commitDashboard(ctx: AppContext, p: Principal, workspace: string, slug: string, text: string, base?: string): Promise<ChangeResult> {
  const r = await saveDashboard(ctx, p, workspace, slug, text.trim() ? parseDashboardText(text) : undefined, base);
  const ws = await requireWorkspace(ctx.db, p, workspace, 'viewer');
  return { address: r.address, status: r.status, message: r.message, ...(r.version ? { version: r.version, link: link(ctx, ws, slug) } : {}) };
}
