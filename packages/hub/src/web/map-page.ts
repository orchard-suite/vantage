/**
 * The Map's pages (VAN-3126): a person's own map at /map, on the rail
 * beside the Desk, and a space's at /w/<space>/map, its Roadmap line in
 * the Spaces panel. Each switches between Mine (Ours for a space) and
 * Everything on one timeline; far out a lane is a program, and a lane
 * opens to its outcomes, an outcome to its path. The roadmap bundle reads
 * the map itself, so the page carries only where and how.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { HttpError, unauthorized } from '../http.ts';
import { accessibleWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { sendPage } from './app-page.ts';
import { isMine, spaceName } from './library.ts';
import type { RoadmapMount } from './list/model.ts';

export type MapPageMode = 'mine' | 'everything';

export interface MapModel {
  readonly title: string;
  /** The reader's own map, or a space's. */
  readonly whose: 'person' | 'space';
  readonly modes: readonly { readonly id: MapPageMode; readonly text: string; readonly href: string; readonly on: boolean }[];
  /** One line under the title: what the mode on draws. */
  readonly about: string;
  readonly mount: RoadmapMount;
}

/** Where a map lives: the reader's own at /map, a space's under it. */
export const mapHref = (ws: AccessibleWorkspace | undefined, mode: MapPageMode): string => `${ws ? `/w/${encodeURIComponent(ws.slug)}/map` : '/map'}${mode === 'everything' ? '?mode=everything' : ''}`;

const ABOUT: Record<'person' | 'space', Record<MapPageMode, string>> = {
  person: {
    mine: 'Who builds what for you now and next, a lane per builder under each program you own, hold, or asked for, and what waits on you. Ranked and Timeline sit beside it.',
    everything: 'Every program you belong to: who builds what now and next, and what waits on you. Ranked lists its work in order; Timeline puts its initiatives on one calendar.',
  },
  space: {
    mine: "Who builds what for this space's people now and next, a lane per builder under each program. Ranked and Timeline sit beside it.",
    everything: "Everything in this space's area: who builds what now and next. Ranked lists its work in order; Timeline puts its initiatives on one calendar.",
  },
};

/** The page around a map: its title, its two modes, and the mount the bundle reads it through. */
export function mapModel(ws: AccessibleWorkspace, person: boolean, mode: MapPageMode, title: string): MapModel {
  const whose = person ? 'person' : 'space';
  const at = person ? undefined : ws;
  return {
    title,
    whose,
    modes: [
      { id: 'mine', text: person ? 'Mine' : 'Ours', href: mapHref(at, 'mine'), on: mode === 'mine' },
      { id: 'everything', text: 'Everything', href: mapHref(at, 'everything'), on: mode === 'everything' },
    ],
    about: ABOUT[whose][mode],
    mount: { kind: '', title, look: 'schedule', query: {}, pick: false, map: { space: ws.slug, mode } },
  };
}

const modeOf = (asked: string | undefined): MapPageMode => (asked === 'everything' ? 'everything' : 'mine');

export function mapRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  app.get('/map', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const own = (await accessibleWorkspaces(ctx.db, p)).find((w) => isMine(w, p.userId));
    if (!own) throw new HttpError(404, 'you have no personal space yet, so no map of your own');
    const mode = modeOf(c.req.query('mode'));
    return sendPage(ctx, c, { title: 'Map', place: { kind: 'map' }, crumbs: [{ label: 'Map' }], view: { kind: 'map', ...mapModel(own, true, mode, 'Your map') } });
  });

  app.get('/w/:workspace/map', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === c.req.param('workspace'));
    if (!ws) throw new HttpError(404, `no space ${c.req.param('workspace')} that you may see`);
    const mode = modeOf(c.req.query('mode'));
    // A person's own space has their own map, on the rail.
    if (isMine(ws, p.userId)) return c.redirect(mapHref(undefined, mode));
    if (ws.kind === 'personal') throw new HttpError(404, "a person's map is their own");
    if (ws.kind === 'area') throw new HttpError(404, 'an area has no map of its own; open its space');
    const name = spaceName(ws, p.userId);
    const crumbs = [{ label: name, href: `/w/${encodeURIComponent(ws.slug)}` }, { label: 'Roadmap' }];
    return sendPage(ctx, c, { title: `${name} roadmap`, place: { kind: 'workspace', slug: ws.slug }, node: 'map', crumbs, view: { kind: 'map', ...mapModel(ws, false, mode, `${name} roadmap`) } });
  });

  return app;
}
