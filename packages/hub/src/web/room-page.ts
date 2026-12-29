/**
 * A space's page (VAN-5017, VAN-5059 point 12), as data the app draws:
 * its head (space-head.ts), its tabs, and the dashboard open under them.
 * It opens on its Overview, the dashboard of its own parts (space-facts.ts)
 * that the hub lays out until its owner changes it; each other dashboard
 * the space owns is a tab beside it, and its boards after them. While it
 * holds nothing yet and copies no tracker, it shows what it can hold.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { Member } from './workspace-data.ts';
import type { DashboardBoard } from './dashboard-model.ts';
import { HttpError } from '../http.ts';
import { workspaceMembers } from './workspace-data.ts';
import { spaceEmpty } from './space-empty.ts';
import { spaceHead, type SpaceHead } from './space-head.ts';
import { spaceBasics } from './space-facts.ts';
import { DASHBOARDS, OVERVIEW, OVERVIEW_NAME } from '../dashboards/model.ts';
import { dashboardsIn } from '../dashboards/repo.ts';
import { dashboardHref, hubOverviewRow, mayChangeDashboards, spaceHolds } from '../dashboards/write.ts';
import { seedSpace } from '../widgets/space.ts';
import { readBoard, widgetEnv } from './dashboard.ts';
import { personTabs } from './profile-page.ts';
import type { ViewTab } from './view-tabs.ts';
import { programKey } from '../catalog/features.ts';
import { guideCover, type GuideCover } from './guide-routes.ts';

export interface SpaceTab {
  readonly slug: string;
  readonly name: string;
  readonly href: string;
}

/** The space's tab row. */
export interface SpaceTabsModel {
  /** Its Overview, then each other dashboard it owns; a person's own space has only its Overview, as their dashboards sit beside Today. */
  readonly tabs: readonly SpaceTab[];
  /** Over a person's own space: their page and its other tabs, in place of `tabs` (VAN-5101). */
  readonly person?: readonly ViewTab[];
  /** Its boards, when it holds a kind of work. */
  readonly boards?: string;
  /** How its program's guide covers its features, when it serves a program. */
  readonly guide?: string;
  /** The reader makes its dashboards: its owner. */
  readonly canMake: boolean;
}

export interface RoomView extends SpaceTabsModel {
  readonly head: SpaceHead;
  readonly board: DashboardBoard;
  /** The dashboards the reader keeps off their home, by `<space>/<slug>`. */
  readonly hidden: readonly string[];
}

/** A space that holds nothing yet: what it can hold, and who is in it. */
export interface EmptySpaceView {
  /** Over a person's own space: their page and its other tabs. */
  readonly person?: readonly ViewTab[];
  readonly head: SpaceHead;
  readonly members: readonly Pick<Member, 'kind' | 'name' | 'role' | 'who'>[];
}

export type SpacePage = { readonly empty: false; readonly view: RoomView } | { readonly empty: true; readonly view: EmptySpaceView };

export async function spacePage(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, workspaces: readonly AccessibleWorkspace[], slug: string = OVERVIEW, hidden: readonly string[] = [], query: Readonly<Record<string, string | undefined>> = {}): Promise<SpacePage> {
  const visiting = !workspaces.some((w) => w.id === ws.id);
  const [b, rows] = await Promise.all([spaceBasics(ctx, p, ws), dashboardsIn(ctx.db, [ws.id])]);
  const { source, scope, program } = b;
  const head = spaceHead({ ws, userId: p.userId, visiting, source, ...(scope ? { scope } : {}), ...(program ? { program } : {}), workspaces });
  const person = ws.kind === 'personal' ? await personTabs(ctx, p, ws, OVERVIEW, true) : undefined;
  // A space that holds nothing yet, and copies no tracker, opens on what it can hold.
  if (slug === OVERVIEW && !rows.length && !source.mirror && !source.sister && !source.mirrors.length && spaceEmpty(b.documents.length, b.kinds.length, b.registries.length)) {
    const members = ws.role === 'author' && ws.kind !== 'area' ? await workspaceMembers(ctx.db, ws) : [];
    return { empty: true, view: { head, ...(person ? { person } : {}), members: members.map((m) => ({ kind: m.kind, name: m.name, role: m.role, ...(m.who ? { who: m.who } : {}) })) } };
  }
  const row = rows.find((r) => r.slug === slug) ?? (slug === OVERVIEW ? hubOverviewRow(ws, b.kinds, b.holdsItems) : undefined);
  if (!row) throw new HttpError(404, `no dashboard ${ws.slug}/${DASHBOARDS}/${slug}; ${ws.slug}/${DASHBOARDS} lists them`);
  const env = widgetEnv(ctx, p, workspaces, ws.slug);
  seedSpace(env, ws, b, workspaces);
  const board = await readBoard(ctx, p, { ws, row, hub: !row.id }, env, query);
  return { empty: false, view: { head, ...spaceTabs(p, ws, b.kinds, rows, visiting), ...(person ? { person } : {}), board, hidden } };
}

/** The tabs over a space's own pages, the same on each of them. */
function spaceTabs(p: Principal, ws: AccessibleWorkspace, kinds: Parameters<typeof spaceHolds>[1], rows: Awaited<ReturnType<typeof dashboardsIn>>, visiting: boolean): SpaceTabsModel {
  const others = ws.kind === 'personal' ? [] : rows.filter((r) => r.slug !== OVERVIEW);
  const tabs = [{ slug: OVERVIEW, name: OVERVIEW_NAME, href: dashboardHref(ws, OVERVIEW) }, ...others.map((r) => ({ slug: r.slug, name: r.name, href: dashboardHref(ws, r.slug) }))];
  const home = `/w/${encodeURIComponent(ws.slug)}`;
  return { tabs, ...(spaceHolds(ws, kinds).work ? { boards: `${home}?tab=work` } : {}), ...(programKey(ws) ? { guide: `${home}?tab=guide` } : {}), canMake: ws.kind !== 'personal' && !visiting && mayChangeDashboards(p, ws) };
}

/** How the guide of a space's program covers its features, under the space's own head and tabs (VAN-5098). */
export async function guideTab(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, workspaces: readonly AccessibleWorkspace[]): Promise<{ readonly head: SpaceHead; readonly tabs: SpaceTabsModel; readonly cover: GuideCover } | undefined> {
  if (!programKey(ws)) return undefined;
  const visiting = !workspaces.some((w) => w.id === ws.id);
  const [b, rows, cover] = await Promise.all([spaceBasics(ctx, p, ws), dashboardsIn(ctx.db, [ws.id]), guideCover(ctx, p, ws)]);
  const head = spaceHead({ ws, userId: p.userId, visiting, source: b.source, ...(b.scope ? { scope: b.scope } : {}), ...(b.program ? { program: b.program } : {}), workspaces });
  return { head, tabs: spaceTabs(p, ws, b.kinds, rows, visiting), cover };
}
