/**
 * Favorite workspaces over HTTP (VAN-5012): the organization's pins at
 * /favorites, an admin's to change, and the caller's own at
 * /me/favorites. Each route goes through the same write the sidebar, the
 * admin console, and the text address `favorites` use.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { memberWorkspaces } from '../authz.ts';
import { FavoritesSettingSchema, WorkspaceSlug, type FavoriteState } from '../favorites/model.ts';
import { favoriteList } from '../favorites/list.ts';
import { favoritesSetting, favoriteState } from '../favorites/repo.ts';
import { writeFavorites } from '../favorites/write.ts';
import type { Principal } from '../auth/principal.ts';

export function favoriteRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  /** The caller's favorites as JSON: the setting, their own, and the list the sidebar draws, with each workspace's name. */
  const mineJson = async (p: Principal, state: FavoriteState): Promise<Record<string, unknown>> => {
    const spaces = await memberWorkspaces(ctx.db, p);
    const names = new Map(spaces.map((w) => [w.slug, w.name]));
    return { mine: state.own.mine, hidden: state.own.hidden, organization: state.setting, favorites: favoriteList(state, new Set(names.keys())).map((f) => ({ ...f, name: names.get(f.slug) ?? f.slug })) };
  };

  reg.add({ method: 'get', path: '/favorites', summary: "The workspaces the organization pins to the top of everyone's sidebar, each at its position among a person's own favorites (0 is first), and whether a person may hide one", tag: 'favorites', auth: 'user', responses: { '200': '{ pinned: [{ workspace, at }], hideable }' } });
  app.get('/favorites', async (c) => c.json(await favoritesSetting(ctx.db, principal(c).orgId)));

  reg.add({ method: 'put', path: '/favorites', summary: "Replace the organization's pinned favorites; an admin's. A pinned workspace shows for everyone who may open it, at its position, and a person cannot remove it unless hideable is true", tag: 'favorites', auth: 'admin', body: { pinned: '[{ workspace: slug, at: 0 }]', hideable: 'false' }, responses: { '200': '{ status, message, pinned, hideable }', '400': 'a workspace that is not in the organization, or one pinned twice', '403': 'not an admin' } });
  app.put('/favorites', async (c) => {
    const p = principal(c);
    const organization = await body(c, FavoritesSettingSchema);
    const r = await writeFavorites(ctx, p, { organization }, p.surface);
    return c.json({ status: r.status, message: r.message, ...r.state.setting });
  });

  reg.add({ method: 'get', path: '/me/favorites', summary: "The caller's favorites: their own in order, the pins they hid, the organization's setting, and favorites, the list the sidebar draws above Spaces", tag: 'favorites', auth: 'user', responses: { '200': '{ mine, hidden, organization: { pinned, hideable }, favorites: [{ slug, name, pinned, removable }] }' } });
  app.get('/me/favorites', async (c) => {
    const p = principal(c);
    return c.json(await mineJson(p, await favoriteState(ctx.db, p.orgId, p.userId)));
  });

  reg.add({ method: 'put', path: '/me/favorites', summary: "Replace the caller's own favorites, as workspace slugs in order, and the pinned workspaces they hide (only when the organization lets them). Only a person has favorites", tag: 'favorites', auth: 'user', body: { mine: '[slug, ...] in order', hidden: 'optional: [slug, ...] of pinned workspaces' }, responses: { '200': 'the same answer as GET', '400': 'a workspace the caller may not open, or a hidden one that is not pinned', '403': 'not a person, or hiding a pin the organization does not let them hide' } });
  app.put('/me/favorites', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ mine: z.array(WorkspaceSlug).max(100), hidden: z.array(WorkspaceSlug).max(50).optional() }).strict());
    const r = await writeFavorites(ctx, p, { mine: input.mine, ...(input.hidden ? { hidden: input.hidden } : {}) }, p.surface);
    return c.json({ status: r.status, message: r.message, ...(await mineJson(p, r.state)) });
  });

  return app;
}
