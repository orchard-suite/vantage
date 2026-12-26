/**
 * Orchestrate (VAN-3126, VAN-3180, VAN-0032): a person's own at
 * /orchestrate, on the rail, and a space's at /w/<space>/orchestrate, its
 * line in the Spaces panel. It is one page that zooms: all programs, one
 * program, an epic or a sprint, one item, kept in the address as `at`. A
 * person's switches between Mine, Ours, and Everything, a space's between
 * Ours and Everything, and each between the four looks, Epics, Builders,
 * Timeline, and List. The loop's stops pick what its one tray holds. The old /map
 * addresses open the same pages.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { HttpError, unauthorized } from '../http.ts';
import { accessibleWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { sendPage } from './app-page.ts';
import { isMine, spaceName } from './library.ts';
import { mapModeOf, type MapMode } from '../tracking/scope-map.ts';
import { WORK_LIST } from './orchestrate-work-model.ts';
import { orchestrateZoom, type OrchestratePage, type ZoomAsk } from './orchestrate-zoom.ts';

export type MapPageMode = MapMode;

export interface MapModel {
  readonly title: string;
  /** The reader's own Orchestrate, or a space's. */
  readonly whose: 'person' | 'space';
  readonly modes: readonly { readonly id: MapPageMode; readonly text: string; readonly href: string; readonly on: boolean }[];
  /** One line under the title: what the mode on draws. */
  readonly about: string;
  /** The zoom in view and everything it draws. */
  readonly zoom: OrchestratePage;
}

/** Where Orchestrate lives: the reader's own at /orchestrate, a space's under it. */
export const mapHref = (ws: AccessibleWorkspace | undefined, mode: MapPageMode): string => `${ws ? `/w/${encodeURIComponent(ws.slug)}/orchestrate` : '/orchestrate'}${mode === 'mine' || (ws && mode === 'ours') ? '' : `?mode=${mode}`}`;

/** The page's title, on the rail and in a space. */
export const ORCHESTRATE = 'Orchestrate';

const ABOUT: Record<'person' | 'space', Partial<Record<MapPageMode, string>>> = {
  person: {
    mine: 'The work you own, hold, or asked for, and what waits on you.',
    ours: 'Every program you belong to, and what waits on you.',
    everything: 'Every program you may see.',
  },
  space: {
    ours: 'The work that serves this space, at every level.',
    everything: "Everything under this space's area.",
  },
};

const MODE_WORD: Record<MapPageMode, string> = { mine: 'Mine', ours: 'Ours', everything: 'Everything' };

/** The page around a zoom: its title and its modes, each keeping the zoom in view. A space has no Mine: its Mine is its Ours. */
export function mapModel(ws: AccessibleWorkspace, person: boolean, mode: MapPageMode, title: string, zoom: OrchestratePage): MapModel {
  const whose = person ? 'person' : 'space';
  const at = person ? undefined : ws;
  const ids: readonly MapPageMode[] = person ? ['mine', 'ours', 'everything'] : ['ours', 'everything'];
  return {
    title,
    whose,
    modes: ids.map((id) => ({ id, text: MODE_WORD[id], href: keepZoom(mapHref(at, id), zoom), on: mode === id })),
    about: ABOUT[whose][mode] ?? '',
    zoom,
  };
}

const modeOf = mapModeOf;

/** A mode's address with the zoom, the look, what it shows, and the filter kept. */
function keepZoom(href: string, z: Pick<OrchestratePage, 'at' | 'look' | 'lens' | 'work'>): string {
  const [path, query] = href.split('?');
  const q = new URLSearchParams(query);
  if (z.at) q.set('at', z.at);
  q.set('look', z.look);
  if (z.lens !== 'everything') q.set('lens', z.lens);
  if (z.work.filter) q.set('query', z.work.filter.query);
  return `${path}?${q.toString()}`;
}

/** What the address asks of the zoom. */
const askOf = (q: (k: string) => string | undefined): ZoomAsk => {
  const at = q('at');
  const look = q('look');
  const stop = q('stop');
  const lens = q('lens');
  const query = q('query');
  return { ...(at ? { at } : {}), ...(look ? { look } : {}), ...(stop ? { stop } : {}), ...(lens ? { lens } : {}), ...(query ? { query } : {}) };
};

export function mapRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  app.get('/orchestrate', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const own = (await accessibleWorkspaces(ctx.db, p)).find((w) => isMine(w, p.userId));
    if (!own) throw new HttpError(404, 'you have no personal space yet, so nothing of your own to orchestrate');
    const mode = modeOf(c.req.query('mode'));
    const zoom = await orchestrateZoom(ctx, p, own.slug, '/orchestrate', mode, askOf((k) => c.req.query(k)));
    return sendPage(ctx, c, { title: ORCHESTRATE, place: { kind: 'map' }, crumbs: [{ label: ORCHESTRATE }], view: { kind: 'map', ...mapModel(own, true, mode, ORCHESTRATE, zoom) } });
  });

  app.get('/w/:workspace/orchestrate', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === c.req.param('workspace'));
    if (!ws) throw new HttpError(404, `no space ${c.req.param('workspace')} that you may see`);
    const asked = modeOf(c.req.query('mode'));
    // A person's own space has their own, on the rail.
    if (isMine(ws, p.userId)) {
      // The zoom, the look, and the stop asked for come along.
      const q = new URL(c.req.url).searchParams;
      q.delete('mode');
      const to = mapHref(undefined, asked);
      return c.redirect(q.size ? `${to}${to.includes('?') ? '&' : '?'}${q.toString()}` : to);
    }
    if (ws.kind === 'personal') throw new HttpError(404, "a person's Orchestrate is their own");
    if (ws.kind === 'area') throw new HttpError(404, 'an area has no Orchestrate of its own; open its space');
    const name = spaceName(ws, p.userId);
    const crumbs = [{ label: name, href: `/w/${encodeURIComponent(ws.slug)}` }, { label: ORCHESTRATE }];
    const mode = asked === 'mine' ? 'ours' : asked;
    const zoom = await orchestrateZoom(ctx, p, ws.slug, `/w/${encodeURIComponent(ws.slug)}/orchestrate`, mode, askOf((k) => c.req.query(k)));
    return sendPage(ctx, c, { title: `${ORCHESTRATE} · ${name}`, place: { kind: 'workspace', slug: ws.slug }, node: 'map', crumbs, view: { kind: 'map', ...mapModel(ws, false, mode, ORCHESTRATE, zoom) } });
  });

  // The old Map addresses open Orchestrate, keeping what they asked for.
  const moved = (c: { req: { url: string } }, to: string): string => `${to}${new URL(c.req.url).search}`;
  app.get('/map', (c) => c.redirect(moved(c, '/orchestrate'), 301));
  app.get('/w/:workspace/map', (c) => c.redirect(moved(c, `/w/${encodeURIComponent(c.req.param('workspace'))}/orchestrate`), 301));

  // The old addresses of a person's own work open the List, keeping its filter.
  for (const old of ['/mine', '/work']) {
    app.get(old, (c) => {
      const query = c.req.query('query')?.trim();
      return c.redirect(`${WORK_LIST}${query ? `&query=${encodeURIComponent(query)}` : ''}`, 301);
    });
  }

  return app;
}
