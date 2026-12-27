/**
 * Orchestrate (VAN-3126, VAN-3180, VAN-0032): a person's own at
 * /orchestrate, on the rail, and a space's at /w/<space>/orchestrate, its
 * line in the Spaces panel. It is one page of three tabs, Plans, Work, and
 * Map, with what is in view kept in the address. A person's switches
 * between Mine, Ours, and Everything, a space's between Ours and
 * Everything. An address of the page as it was, with a look, a stop, or a
 * zoom, opens the tab that does its job now, and so does the old /map.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { HttpError, unauthorized } from '../http.ts';
import { accessibleWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { sendPage } from './app-page.ts';
import { isMine, spaceName } from './library.ts';
import { mapModeOf, type MapMode } from '../tracking/scope-map.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from '../tracking/access.ts';
import { isPlan } from '../tracking/plans.ts';
import { WORK_LIST } from './orchestrate-work-model.ts';
import { orchestratePage, type PageAsk } from './orchestrate-page.ts';
import { pageHref, type OrchestratePage } from './orchestrate-page-model.ts';

export type MapPageMode = MapMode;

export interface MapModel {
  readonly title: string;
  /** The reader's own Orchestrate, or a space's. */
  readonly whose: 'person' | 'space';
  /** The space whose Orchestrate this is, when it is a space's. */
  readonly space?: { readonly name: string; readonly href: string };
  readonly modes: readonly { readonly id: MapPageMode; readonly text: string; readonly href: string; readonly on: boolean }[];
  /** One line under the title: what the mode on draws. */
  readonly about: string;
  /** The tab in view and everything it draws. */
  readonly page: OrchestratePage;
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

/** The page around a tab: its title and its modes, each keeping what is in view. A space has no Mine: its Mine is its Ours. */
export function mapModel(ws: AccessibleWorkspace, person: boolean, mode: MapPageMode, title: string, page: OrchestratePage, name = ws.slug): MapModel {
  const whose = person ? 'person' : 'space';
  const at = person ? undefined : ws;
  const ids: readonly MapPageMode[] = person ? ['mine', 'ours', 'everything'] : ['ours', 'everything'];
  const { tab, view, query, program, lens, sort, group, cols } = page;
  const kept = { tab, ...(view ? { view } : {}), ...(query ? { query } : {}), ...(program ? { program } : {}), ...(tab === 'map' && lens !== 'state' ? { lens } : {}), ...(sort ? { sort } : {}), ...(group ? { group } : {}), ...(cols ? { cols } : {}), ...(tab === 'plans' && page.at ? { at: page.at } : {}) };
  return {
    title,
    whose,
    ...(at ? { space: { name, href: `/w/${encodeURIComponent(at.slug)}` } } : {}),
    modes: ids.map((id) => ({ id, text: MODE_WORD[id], href: pageHref(mapHref(at, 'ours').split('?')[0]!, id, kept), on: mode === id })),
    about: ABOUT[whose][mode] ?? '',
    page,
  };
}

const modeOf = mapModeOf;
const PARTS = ['tab', 'at', 'in', 'program', 'view', 'query', 'lens', 'sort', 'group', 'cols'] as const;

/** What the address asks of the page. */
const askOf = (q: (k: string) => string | undefined): PageAsk => Object.fromEntries(PARTS.flatMap((k) => (q(k)?.trim() ? [[k, q(k)!.trim()]] : [])));

/** The key of the outermost item above one, the item itself when nothing is. */
async function topOf(ctx: AppContext, id: string): Promise<string> {
  const [r] = await ctx.dbRead.query<{ key: string }>(
    'with recursive up(id, depth) as (select $1::text, 0 union all select i.parent_id, up.depth + 1 from items i join up on i.id = up.id where i.parent_id is not null and up.depth < 12) select i.key from up join items i on i.id = up.id order by up.depth desc limit 1',
    [id],
  );
  return r!.key;
}

const KEY = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

/** Where an address of the page as it was goes: a look, a stop, and a zoom, each to the tab that does its job. */
async function oldAddress(ctx: AppContext, p: Principal, base: string, mode: MapPageMode, q: (k: string) => string | undefined): Promise<string | undefined> {
  const [look, stop, at] = [q('look'), q('stop'), q('at')?.trim()];
  if (q('tab') || !(look || stop || at)) return undefined;
  const query = q('query')?.trim();
  const kept = query ? { query } : {};
  if (at && KEY.test(at)) {
    const f = await findItem(ctx, p, at);
    if (isPlan(f.kind.definition)) return pageHref(base, mode, { tab: 'plans', at: f.item.key });
    const top = await topOf(ctx, f.item.id);
    return pageHref(base, mode, top === f.item.key ? { tab: 'map', in: top, ...kept } : { tab: 'map', in: top, at: f.item.key, ...kept });
  }
  const program = at ? { program: at } : {};
  if (look === 'builders') return pageHref(base, mode, { tab: 'plans', at: 'now', ...program });
  if (look === 'list' || query) return pageHref(base, mode, { tab: 'work', ...program, ...kept });
  if (look === 'timeline' || stop) return pageHref(base, mode, { tab: 'plans', ...program });
  return pageHref(base, mode, { tab: 'map', ...program });
}

export function mapRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  app.get('/orchestrate', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const own = (await accessibleWorkspaces(ctx.db, p)).find((w) => isMine(w, p.userId));
    if (!own) throw new HttpError(404, 'you have no personal space yet, so nothing of your own to orchestrate');
    const mode = modeOf(c.req.query('mode'));
    const q = (k: string): string | undefined => c.req.query(k);
    const old = await oldAddress(ctx, p, '/orchestrate', mode, q);
    if (old) return c.redirect(old);
    const page = await orchestratePage(ctx, p, own.slug, '/orchestrate', mode, askOf(q));
    return sendPage(ctx, c, { title: ORCHESTRATE, place: { kind: 'map' }, crumbs: [{ label: ORCHESTRATE }], view: { kind: 'map', ...mapModel(own, true, mode, ORCHESTRATE, page) } });
  });

  app.get('/w/:workspace/orchestrate', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === c.req.param('workspace'));
    if (!ws) throw new HttpError(404, `no space ${c.req.param('workspace')} that you may see`);
    const asked = modeOf(c.req.query('mode'));
    // A person's own space has their own, on the rail.
    if (isMine(ws, p.userId)) {
      // What the address asked for comes along.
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
    const base = `/w/${encodeURIComponent(ws.slug)}/orchestrate`;
    const q = (k: string): string | undefined => c.req.query(k);
    const old = await oldAddress(ctx, p, base, mode, q);
    if (old) return c.redirect(old);
    const page = await orchestratePage(ctx, p, ws.slug, base, mode, askOf(q));
    return sendPage(ctx, c, { title: `${ORCHESTRATE} · ${name}`, place: { kind: 'workspace', slug: ws.slug }, node: 'map', crumbs, view: { kind: 'map', ...mapModel(ws, false, mode, ORCHESTRATE, page, name) } });
  });

  // The old Map addresses open Orchestrate, keeping what they asked for.
  const moved = (c: { req: { url: string } }, to: string): string => `${to}${new URL(c.req.url).search}`;
  app.get('/map', (c) => c.redirect(moved(c, '/orchestrate'), 301));
  app.get('/w/:workspace/map', (c) => c.redirect(moved(c, `/w/${encodeURIComponent(c.req.param('workspace'))}/orchestrate`), 301));

  // The old addresses of a person's own work open the Work tab, keeping its filter.
  for (const old of ['/mine', '/work']) {
    app.get(old, (c) => {
      const query = c.req.query('query')?.trim();
      return c.redirect(`${WORK_LIST}${query ? `&query=${encodeURIComponent(query)}` : ''}`, 301);
    });
  }

  return app;
}
