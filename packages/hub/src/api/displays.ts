/**
 * A space's default display for everyone (VAN-5017): the view each of its
 * lists opens on, and that view's grouping, ordering, properties, and
 * density, set by a person who may author the space. A reader's own
 * display (their preferences, prefs/display.ts) still wins over it. And a
 * board's shared named views (VAN-3101), which belong to the space: how a
 * space is set up, so its leads keep them while a mirror locks its content
 * (VAN-3076), and another author proposes a change to them (VAN-3179).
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
import { PlaceDisplaySchema, PlaceSchema, SpaceDisplaysSchema, ViewDisplaySchema, VIEWS } from '../prefs/display.ts';
import { BoardViewInputSchema, boardViewsAt, ViewIdSchema } from '../prefs/board-views.ts';
import { boardAt, checkBoardView, writeBoardView } from '../prefs/board-view-write.ts';
import { leadOrPropose } from '../tracking/setup-propose.ts';

const SharedBody = z.object({ view: z.enum(VIEWS), display: ViewDisplaySchema }).strict();

export function displayRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/workspaces/:workspace/displays', summary: "The space's default display for everyone, by list: a kind's slug in the space, or all for all its work. A reader's own display wins over it", tag: 'workspaces', params: ['workspace'], auth: 'viewer', responses: { '200': '{ displays: { "<space>/<kind>": { view, views: { <view>: { group, order, props, density } } } } }' } });
  app.get('/workspaces/:workspace/displays', async (c) => {
    const ws = await requireWorkspace(ctx.db, principal(c), c.req.param('workspace'), 'viewer');
    const parsed = SpaceDisplaysSchema.safeParse(ws.settings['displays'] ?? {});
    return c.json({ displays: parsed.success ? parsed.data : {} });
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/displays/:list', summary: "Set the default for everyone on one of the space's lists, a kind's slug or all: the view it opens on and that view's choices. One view of the Work page is named after an @: all@bugs. Only a person who may author the space sets it", tag: 'workspaces', params: ['workspace', 'list'], body: { view: 'focus, schedule, ranked, timeline, list, board, table, tree, picture, or heat', display: '{ group, order, props, density }' }, auth: 'author', responses: { '200': 'set', '400': 'a list the space does not hold' } });
  app.put('/workspaces/:workspace/displays/:list', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author');
    const [list = '', view] = c.req.param('list').split('@');
    const { place: whole } = await boardAt(ctx, p.orgId, ws, list);
    const place = view === undefined ? whole : `${whole}@${view}`;
    if (!PlaceSchema.safeParse(place).success) throw badRequest(`${list}@${view} names no view of the list`);
    const input = await body(c, SharedBody);
    // One place changes in one statement, so two authors setting two lists never undo each other.
    const current = PlaceDisplaySchema.parse((SpaceDisplaysSchema.safeParse(ws.settings['displays'] ?? {}).data ?? {})[place] ?? {});
    const next = { view: input.view, views: { ...current.views, [input.view]: input.display } };
    await ctx.db.query(`update workspaces set settings = jsonb_set(coalesce(settings, '{}'::jsonb) || jsonb_build_object('displays', coalesce(settings -> 'displays', '{}'::jsonb)), array['displays', $2::text], $3::jsonb) where id = $1`, [ws.id, place, JSON.stringify(next)]);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'workspace.display', surface: p.surface, target: `workspace:${ws.id}`, details: { place, view: input.view } });
    return c.json({ place, display: next });
  });


  reg.add({ method: 'get', path: '/workspaces/:workspace/boards/:list', summary: "A board's shared named views (VAN-3101), a kind's slug or all: each with its query, swimlanes, card fields, order, density, the states it folds into named columns, who made it, and the day it was last opened. The board's columns are always the lifecycle", tag: 'workspaces', params: ['workspace', 'list'], auth: 'viewer', responses: { '200': '{ views: [...] }' } });
  app.get('/workspaces/:workspace/boards/:list', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    const { place } = await boardAt(ctx, p.orgId, ws, c.req.param('list'));
    return c.json({ place, views: boardViewsAt(ws.settings, place) });
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/boards/:list/views/:view', summary: "Make or change one of a board's shared views (VAN-3101): everyone who opens the board picks from the same views. It sets the slice and the look, never the columns, though it may fold states into named columns that hold every state once. Only the space's leads (VAN-3179), also while a mirror locks its content; another author's view is kept as a proposal for them, and the answer is 403 naming the leads and the proposal", tag: 'workspaces', params: ['workspace', 'list', 'view'], body: { name: 'its name', query: 'optional: the items it shows', lanes: 'optional: owner, holder, or l-<label>', props: 'optional: the fields cards show', order: 'optional', density: 'optional: comfortable or compact', columns: 'optional: [{ name, states: [...] }]', done: 'optional: the query its done columns hold, such as moved: -30d; with none, what finished this week' }, auth: 'author', responses: { '200': 'saved', '400': 'a query or columns that do not stand', '403': 'not a lead: names the leads and the proposal it was kept as' } });
  app.put('/workspaces/:workspace/boards/:list/views/:view', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author', { over: 'membership' });
    const id = ViewIdSchema.parse(c.req.param('view'));
    const list = c.req.param('list');
    const input = await body(c, BoardViewInputSchema);
    checkBoardView((await boardAt(ctx, p.orgId, ws, list)).kind, input);
    await leadOrPropose(ctx, p, ws, { id: 'c1', do: 'board', space: ws.slug, board: list, view: id, set: input });
    const r = await writeBoardView(ctx, p, ws, list, id, input);
    return c.json({ place: r.place, view: r.view });
  });

  reg.add({ method: 'delete', path: '/workspaces/:workspace/boards/:list/views/:view', summary: "Remove one of a board's shared views (VAN-3101); a person who had it open sees the whole board. Only the space's leads; another author's removal is kept as a proposal for them (VAN-3179)", tag: 'workspaces', params: ['workspace', 'list', 'view'], auth: 'author', responses: { '200': 'removed', '404': 'no such view' } });
  app.delete('/workspaces/:workspace/boards/:list/views/:view', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author', { over: 'membership' });
    const id = c.req.param('view');
    const list = c.req.param('list');
    const { place } = await boardAt(ctx, p.orgId, ws, list);
    if (!boardViewsAt(ws.settings, place).some((v) => v.id === id)) return c.json({ error: `${place} has no view ${id}` }, 404);
    await leadOrPropose(ctx, p, ws, { id: 'c1', do: 'board', space: ws.slug, board: list, view: id, remove: true });
    const r = await writeBoardView(ctx, p, ws, list, id, null);
    return c.json({ place: r.place, removed: r.removed });
  });

  return app;
}
