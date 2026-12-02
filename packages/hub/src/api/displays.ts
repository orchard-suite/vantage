/**
 * A space's default display for everyone (VAN-5017): the view each of its
 * lists opens on, and that view's grouping, ordering, properties, and
 * density, set by a person who may author the space. A reader's own
 * display (their preferences, prefs/display.ts) still wins over it. And a
 * board's shared named views (VAN-3101), which belong to the space: how a
 * space is set up, so its authors keep them while a mirror locks its
 * content (VAN-3076).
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
import { BOARD_VIEWS_MAX, BoardViewInputSchema, boardViewsAt, columnsProblem, keepBoardViews, ViewIdSchema, type BoardView } from '../prefs/board-views.ts';
import { parseQuery } from '../tracking/query.ts';
import type { AccessibleWorkspace } from '../authz.ts';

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

  /** The place of one of the space's boards, a kind's prefix or all, and that kind. */
  const boardOf = async (ws: AccessibleWorkspace, orgId: string, list: string) => {
    const kinds = await kindsIn(ctx.db, orgId, [ws.id]);
    const kind = kinds.find((k) => k.prefix === list);
    if (list !== 'all' && !kind) throw badRequest(`${ws.slug} holds no kind ${list}; name one of its kinds (${kinds.map((k) => k.prefix).join(', ') || 'none'}) or all`);
    return { place: placeOf(ws.slug, list === 'all' ? undefined : list), kind };
  };
  const keepViews = (wsId: string, place: string, views: readonly BoardView[]) => keepBoardViews(ctx.db, wsId, place, views);

  reg.add({ method: 'get', path: '/workspaces/:workspace/boards/:list', summary: "A board's shared named views (VAN-3101), a kind's prefix or all: each with its query, swimlanes, card fields, order, density, the states it folds into named columns, who made it, and the day it was last opened. The board's columns are always the lifecycle", tag: 'workspaces', params: ['workspace', 'list'], auth: 'viewer', responses: { '200': '{ views: [...] }' } });
  app.get('/workspaces/:workspace/boards/:list', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    const { place } = await boardOf(ws, p.orgId, c.req.param('list'));
    return c.json({ place, views: boardViewsAt(ws.settings, place) });
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/boards/:list/views/:view', summary: "Make or change one of a board's shared views (VAN-3101): everyone who opens the board picks from the same views. It sets the slice and the look, never the columns, though it may fold states into named columns that hold every state once. Anyone who may author the space, also while a mirror locks its content", tag: 'workspaces', params: ['workspace', 'list', 'view'], body: { name: 'its name', query: 'optional: the items it shows', lanes: 'optional: owner, holder, or l-<label>', props: 'optional: the fields cards show', order: 'optional', density: 'optional: comfortable or compact', columns: 'optional: [{ name, states: [...] }]' }, auth: 'author', responses: { '200': 'saved', '400': 'a query or columns that do not stand' } });
  app.put('/workspaces/:workspace/boards/:list/views/:view', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author', { over: 'membership' });
    const id = ViewIdSchema.parse(c.req.param('view'));
    const { place, kind } = await boardOf(ws, p.orgId, c.req.param('list'));
    const input = await body(c, BoardViewInputSchema);
    if (input.query) parseQuery(input.query);
    const problem = columnsProblem(kind?.definition, input.columns);
    if (problem) throw badRequest(problem);
    const views = boardViewsAt(ws.settings, place);
    const was = views.find((v) => v.id === id);
    if (!was && views.length >= BOARD_VIEWS_MAX) throw badRequest(`a board keeps at most ${BOARD_VIEWS_MAX} views; remove one first`);
    const view: BoardView = { ...input, id, by: was?.by ?? p.userId, made: was?.made ?? new Date().toISOString(), ...(was?.opened ? { opened: was.opened } : {}) };
    await keepViews(ws.id, place, was ? views.map((v) => (v.id === id ? view : v)) : [...views, view]);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'workspace.board-view', surface: p.surface, target: `workspace:${ws.id}`, details: { place, view: id, made: !was } });
    return c.json({ place, view });
  });

  reg.add({ method: 'delete', path: '/workspaces/:workspace/boards/:list/views/:view', summary: "Remove one of a board's shared views (VAN-3101); a person who had it open sees the whole board", tag: 'workspaces', params: ['workspace', 'list', 'view'], auth: 'author', responses: { '200': 'removed', '404': 'no such view' } });
  app.delete('/workspaces/:workspace/boards/:list/views/:view', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author', { over: 'membership' });
    const id = c.req.param('view');
    const { place } = await boardOf(ws, p.orgId, c.req.param('list'));
    const views = boardViewsAt(ws.settings, place);
    if (!views.some((v) => v.id === id)) return c.json({ error: `${place} has no view ${id}` }, 404);
    await keepViews(ws.id, place, views.filter((v) => v.id !== id));
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'workspace.board-view.remove', surface: p.surface, target: `workspace:${ws.id}`, details: { place, view: id } });
    return c.json({ place, removed: id });
  });

  return app;
}
