/**
 * Orchestrate (VAN-3126, VAN-3180): a person's own at /orchestrate, on the
 * rail, and a space's at /w/<space>/orchestrate, its line in the Spaces
 * panel. A person's switches between Mine, Ours, and Everything, a space's
 * between Ours and Everything, and each between Plan, Epics, Builders, and
 * Timeline. It opens on the plan that runs (VAN-3211), else on Epics, with
 * the orders in motion above it.
 * The roadmap bundle reads the space's map itself, so the page carries
 * where, how, and the orders. The old /map addresses open the same pages.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { HttpError, unauthorized } from '../http.ts';
import { accessibleWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { sendPage } from './app-page.ts';
import { isMine, spaceName } from './library.ts';
import type { RoadmapMount } from './list/model.ts';
import { mapModeOf, type MapMode } from '../tracking/scope-map.ts';
import { ordersView, type OrdersView } from './orders-model.ts';
import type { PageAction } from './app-page.ts';
import { planRunOf, type PlanRunView, type RunOf } from './orchestrate-plan.ts';

export type MapPageMode = MapMode;

export interface MapModel {
  readonly title: string;
  /** The reader's own map, or a space's. */
  readonly whose: 'person' | 'space';
  readonly modes: readonly { readonly id: MapPageMode; readonly text: string; readonly href: string; readonly on: boolean }[];
  /** One line under the title: what the mode on draws. */
  readonly about: string;
  readonly mount: RoadmapMount;
  /** The orders the reader sees here: a person's own, or those on a space's work. */
  readonly orders: OrdersView;
  /** The plan that runs here, which the Plan look draws; none when nothing runs. */
  readonly plan?: PlanRunView;
}

/** The page's own act: Order opens the picker on the roadmap, which starts an initiative from its top. */
export const ORDER_ACT: PageAction = { label: 'Order', icon: 'plus', primary: true, act: 'order' };

/** Where Orchestrate lives: the reader's own at /orchestrate, a space's under it. */
export const mapHref = (ws: AccessibleWorkspace | undefined, mode: MapPageMode): string => `${ws ? `/w/${encodeURIComponent(ws.slug)}/orchestrate` : '/orchestrate'}${mode === 'mine' || (ws && mode === 'ours') ? '' : `?mode=${mode}`}`;

/** The page's title, on the rail and in a space. */
export const ORCHESTRATE = 'Orchestrate';

const LOOKS = 'Plan runs the plan that runs now, in its order; Builders shows who builds what today; Epics orders a whole epic; Timeline puts them on one calendar.';

const ABOUT: Record<'person' | 'space', Partial<Record<MapPageMode, string>>> = {
  person: {
    mine: `The work you own, hold, or asked for, and what waits on you. ${LOOKS}`,
    ours: `The roadmap of every program you belong to, and what waits on you. ${LOOKS}`,
    everything: `The roadmap of every program you may see. ${LOOKS}`,
  },
  space: {
    ours: `The work that serves this space, at every level. ${LOOKS}`,
    everything: `The roadmap under this space's area. ${LOOKS}`,
  },
};

const MODE_WORD: Record<MapPageMode, string> = { mine: 'Mine', ours: 'Ours', everything: 'Everything' };

/** The page around a map: its title, its modes, the mount the bundle reads it through, and the orders. A space has no Mine: its Mine is its Ours. */
export function mapModel(ws: AccessibleWorkspace, person: boolean, asked: MapPageMode, title: string, orders: OrdersView, plan?: PlanRunView): MapModel {
  const whose = person ? 'person' : 'space';
  const at = person ? undefined : ws;
  const mode = !person && asked === 'mine' ? 'ours' : asked;
  const ids: readonly MapPageMode[] = person ? ['mine', 'ours', 'everything'] : ['ours', 'everything'];
  return {
    title,
    whose,
    modes: ids.map((id) => ({ id, text: MODE_WORD[id], href: mapHref(at, id), on: mode === id })),
    about: ABOUT[whose][mode] ?? '',
    mount: { kind: '', title, look: plan ? 'plan' : 'initiatives', query: {}, pick: false, map: { space: ws.slug, mode } },
    orders,
    ...(plan ? { plan } : {}),
  };
}

const modeOf = mapModeOf;

export function mapRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  app.get('/orchestrate', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const own = (await accessibleWorkspaces(ctx.db, p)).find((w) => isMine(w, p.userId));
    if (!own) throw new HttpError(404, 'you have no personal space yet, so nothing of your own to orchestrate');
    const mode = modeOf(c.req.query('mode'));
    const orders = await ordersView(ctx, p, { person: true });
    const plan = await planRunOf(ctx, p, { person: mode === 'mine' ? 'mine' : 'all' } satisfies RunOf, c.req.query('plan'));
    return sendPage(ctx, c, { title: ORCHESTRATE, place: { kind: 'map' }, crumbs: [{ label: ORCHESTRATE }], actions: [ORDER_ACT], view: { kind: 'map', ...mapModel(own, true, mode, ORCHESTRATE, orders, plan) } });
  });

  app.get('/w/:workspace/orchestrate', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === c.req.param('workspace'));
    if (!ws) throw new HttpError(404, `no space ${c.req.param('workspace')} that you may see`);
    const mode = modeOf(c.req.query('mode'));
    // A person's own space has their own, on the rail.
    if (isMine(ws, p.userId)) return c.redirect(mapHref(undefined, mode));
    if (ws.kind === 'personal') throw new HttpError(404, "a person's Orchestrate is their own");
    if (ws.kind === 'area') throw new HttpError(404, 'an area has no Orchestrate of its own; open its space');
    const name = spaceName(ws, p.userId);
    const crumbs = [{ label: name, href: `/w/${encodeURIComponent(ws.slug)}` }, { label: ORCHESTRATE }];
    const orders = await ordersView(ctx, p, { workspace: ws.id });
    const plan = await planRunOf(ctx, p, { workspace: ws.id }, c.req.query('plan'));
    return sendPage(ctx, c, { title: `${ORCHESTRATE} · ${name}`, place: { kind: 'workspace', slug: ws.slug }, node: 'map', crumbs, actions: [ORDER_ACT], view: { kind: 'map', ...mapModel(ws, false, mode, ORCHESTRATE, orders, plan) } });
  });

  // The old Map addresses open Orchestrate, keeping what they asked for.
  const moved = (c: { req: { url: string } }, to: string): string => `${to}${new URL(c.req.url).search}`;
  app.get('/map', (c) => c.redirect(moved(c, '/orchestrate'), 301));
  app.get('/w/:workspace/map', (c) => c.redirect(moved(c, `/w/${encodeURIComponent(c.req.param('workspace'))}/orchestrate`), 301));

  return app;
}
