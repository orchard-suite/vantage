/**
 * A space's default display for everyone (VAN-5017): the view each of its
 * lists opens on, and that view's grouping, ordering, properties, and
 * density, set by a person who may author the space. A reader's own
 * display (their preferences, prefs/display.ts) still wins over it.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal, who } from './common.ts';
import { requireWorkspace } from '../authz.ts';
import { audit } from '../audit.ts';
import { badRequest } from '../http.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { placeOf, PlaceDisplaySchema, SpaceDisplaysSchema, ViewDisplaySchema, VIEWS } from '../prefs/display.ts';

const SharedBody = z.object({ view: z.enum(VIEWS), display: ViewDisplaySchema }).strict();

export function displayRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/workspaces/:workspace/displays', summary: "The space's default display for everyone, by list: a kind's prefix, or all for all its work. A reader's own display wins over it", tag: 'workspaces', params: ['workspace'], auth: 'viewer', responses: { '200': '{ displays: { "<space>/<prefix>": { view, views: { <view>: { group, order, props, density } } } } }' } });
  app.get('/workspaces/:workspace/displays', async (c) => {
    const ws = await requireWorkspace(ctx.db, principal(c), c.req.param('workspace'), 'viewer');
    const parsed = SpaceDisplaysSchema.safeParse(ws.settings['displays'] ?? {});
    return c.json({ displays: parsed.success ? parsed.data : {} });
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/displays/:list', summary: "Set the default for everyone on one of the space's lists, a kind's prefix or all: the view it opens on and that view's choices. Only a person who may author the space sets it", tag: 'workspaces', params: ['workspace', 'list'], body: { view: 'list, board, backlog, timeline, path, table, or tree', display: '{ group, order, props, density }' }, auth: 'author', responses: { '200': 'set', '400': 'a list the space does not hold' } });
  app.put('/workspaces/:workspace/displays/:list', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author');
    const list = c.req.param('list');
    const kinds = await kindsIn(ctx.db, p.orgId, [ws.id]);
    if (list !== 'all' && !kinds.some((k) => k.prefix === list)) throw badRequest(`${ws.slug} holds no kind ${list}; name one of its kinds (${kinds.map((k) => k.prefix).join(', ') || 'none'}) or all`);
    const input = await body(c, SharedBody);
    const place = placeOf(ws.slug, list === 'all' ? undefined : list);
    // One place changes in one statement, so two authors setting two lists never undo each other.
    const current = PlaceDisplaySchema.parse((SpaceDisplaysSchema.safeParse(ws.settings['displays'] ?? {}).data ?? {})[place] ?? {});
    const next = { view: input.view, views: { ...current.views, [input.view]: input.display } };
    await ctx.db.query(`update workspaces set settings = jsonb_set(coalesce(settings, '{}'::jsonb) || jsonb_build_object('displays', coalesce(settings -> 'displays', '{}'::jsonb)), array['displays', $2::text], $3::jsonb) where id = $1`, [ws.id, place, JSON.stringify(next)]);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'workspace.display', surface: p.surface, target: `workspace:${ws.id}`, details: { place, view: input.view } });
    return c.json({ place, display: next });
  });

  return app;
}
