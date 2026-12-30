/**
 * The item query over HTTP (VAN-3042): the command form, and saved
 * queries. A query alone is the find verb's `query` parameter (GET
 * /items?query=...); a command is a query, `|`, and a change, applied to
 * each item it found through the same verbs a single act calls. A saved
 * query is kept by its slug; anyone in the organization reads it, and
 * only its owner rewrites or removes it.
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { badRequest, notFound } from '../http.ts';
import { requireWorkspace } from '../authz.ts';
import { runCommand } from '../tracking/command.ts';
import { listSaved, savedLink, savedQuery, writeSaved } from '../tracking/saved-query.ts';
import { QUERY_MAX } from '../tracking/query.ts';
import { queryRoadmap } from '../tracking/roadmap-view.ts';
import { roadmapLevels } from '../tracking/roadmap-levels.ts';
import { itemSchedule, scheduleOf } from '../tracking/schedule.ts';
import { kindPlace, mapModeOf, mapPlaces } from '../tracking/scope-map.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { findItem } from '../tracking/access.ts';
import { orchestrateRows } from '../web/orchestrate-page.ts';
import { spaceRows } from '../web/space-work.ts';

const CommandBody = z.object({ command: z.string().min(1).max(QUERY_MAX) }).strict();
const SavedBody = z.object({ name: z.string().min(1).max(200).optional(), query: z.string().max(QUERY_MAX), space: z.string().trim().min(1).max(64).optional(), plans: z.boolean().optional() }).strict();

const idem = (c: Context<HubEnv>): string => {
  const k = c.req.header('idempotency-key')?.trim();
  if (!k) throw badRequest('a command carries an Idempotency-Key header, so a command sent twice makes each change once');
  if (k.length > 160) throw badRequest('an Idempotency-Key is at most 160 characters');
  return k;
};

export function queryRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'post', path: '/items/command', summary: 'A query, |, and a change (move, note, label, owner, scope, parent, delegate, watch, hold, release, discard with its note, restore on a query with is: discarded), applied to each item the query found, in key order, at most 50 a call: each change is its own event through the gate; answers a line per change or refusal and, while items are left, next: the command for the next page. It never reports done on a kind its proof moves', tag: 'items', body: { command: 'kind: SW state: todo | label: size=M' }, auth: 'user' });
  app.post('/items/command', async (c) => c.json(await runCommand(ctx, principal(c), (await body(c, CommandBody)).command, idem(c))));

  reg.add({ method: 'get', path: '/roadmap', summary: "Any set of items a query names as a roadmap across their kinds (VAN-3068): the same answer a kind's roadmap gives, its lanes the horizons when every kind drawn has one, else the state classes; a space's own is query=workspace:<slug> parent:none, a saved query's is query=saved:<slug>. level names a kind (VAN-3051): the answer is that kind's items among these and all below them, each with its parent. Finished work past the cap is a page away: past.next names it, sent back as past; past=newest reads finished work alone from its newest. lanes names a field its lanes are read by (VAN-3050): scope, the team that owns the work, with load: each team's hours in each week from today, by its items' forecasts, against the hours a week it states; or any other field or label of the items (owner, state, epic, plan, parent, kind, workspace, size)", tag: 'items', query: ['query', 'toward', 'title', 'lanes', 'level', 'past'], auth: 'user' });
  app.get('/roadmap', async (c) => {
    const query = c.req.query('query');
    if (!query) throw badRequest('a roadmap of a query names its query: /roadmap?query=workspace:shop parent:none');
    return c.json(await queryRoadmap(ctx, principal(c), query, { toward: c.req.query('toward'), title: c.req.query('title'), level: c.req.query('level') || undefined, past: c.req.query('past') || undefined, lanes: c.req.query('lanes') || undefined }));
  });

  reg.add({ method: 'get', path: '/roadmap/levels', summary: "The levels around a roadmap (VAN-3051), as its level bar shows them, through part-of across kinds: here, the item it stands on when its query says under:<key>; above, the parents; below, the kinds of its items and all under them, each an address GET /roadmap takes as level; into, the items one step down that have parts. Named as the roadmap is, by kind, query, or both", tag: 'items', query: ['kind', 'query'], auth: 'user' });
  app.get('/roadmap/levels', async (c) => {
    const [kind, query] = [c.req.query('kind') || undefined, c.req.query('query') || undefined];
    if (!kind && !query) throw badRequest('the levels are those around a kind or a query: /roadmap/levels?query=under:SW-12');
    return c.json(await roadmapLevels(ctx, principal(c), { kind, query }));
  });

  reg.add({ method: 'get', path: '/orchestrate/work', summary: "Every open row of an Orchestrate, as its Work and Map draw them. Over much open work the page itself opens on the first rows and counts the rest; this is the rest. space and mode (mine, ours, or everything) are Orchestrate's own; of=work reads the space's own Work page, its people's tasks and risks with it. For a few items, ask GET /items?query=", tag: 'items', query: ['space', 'mode', 'of'], auth: 'user' });
  app.get('/orchestrate/work', async (c) => {
    const space = c.req.query('space')?.trim();
    if (!space) throw badRequest('it names the space whose Orchestrate it is: /orchestrate/work?space=shop');
    if (c.req.query('of') === 'work') return c.json(await spaceRows(ctx, principal(c), await requireWorkspace(ctx.db, principal(c), space, 'viewer')));
    return c.json(await orchestrateRows(ctx, principal(c), space, mapModeOf(c.req.query('mode'))));
  });

  reg.add({ method: 'get', path: '/schedule', summary: "A roadmap's schedule (VAN-3166): each program's builders and the cards each runs next in the program's lineup, in agent time from now, with likely and late ends; what each shipped today and its release; the lines no builder carries; its limit and why; and every gate that waits on the reader, with its act. space and mode (mine, ours, or everything) read a space's Orchestrate; kind reads one kind's program; item reads one item as an epic of its own, for its run sheet (VAN-3181): its open parts, what they wait on and what waits on them, and the builders on them, with no limit, no gates, and nothing else of its program", tag: 'items', query: ['space', 'mode', 'kind', 'item'], auth: 'user' });
  app.get('/schedule', async (c) => {
    const p = principal(c);
    const kind = c.req.query('kind');
    const space = c.req.query('space');
    const item = c.req.query('item');
    if (item) {
      const f = await findItem(ctx, p, item);
      return c.json(await itemSchedule(ctx, p, f));
    }
    if (kind) {
      const k = await kindNamed(ctx.dbRead, p.orgId, kind);
      if (!k) throw notFound(`kind ${kind}`);
      return c.json(await scheduleOf(ctx, p, [await kindPlace(ctx, p, k)], { person: false }));
    }
    if (!space) throw badRequest('a schedule names a space (with mode mine, ours, or everything) or a kind: /schedule?space=shop&mode=everything');
    const { person, places } = await mapPlaces(ctx, p, space, mapModeOf(c.req.query('mode')));
    return c.json(await scheduleOf(ctx, p, places, { person }));
  });

  reg.add({ method: 'get', path: '/queries', summary: "Saved queries: the caller's first, then the organization's, newest first, a page at a time", tag: 'items', query: ['limit', 'offset'], auth: 'user' });
  app.get('/queries', async (c) => {
    const n = (k: string): number | undefined => (c.req.query(k) ? Number(c.req.query(k)) : undefined);
    const r = await listSaved(ctx, principal(c), n('limit') ?? 50, n('offset') ?? 0);
    return c.json({ queries: r.queries.map((q) => ({ ...q, url: savedLink(ctx, q.slug) })), total: r.total });
  });

  reg.add({ method: 'get', path: '/queries/:slug', summary: 'One saved query: its name, owner, text, and link; read its items with GET /items?query=saved:<slug>', tag: 'items', params: ['slug'], auth: 'user' });
  app.get('/queries/:slug', async (c) => {
    const q = await savedQuery(ctx, principal(c), c.req.param('slug'));
    return c.json({ query: { ...q, url: savedLink(ctx, q.slug) } });
  });

  reg.add({ method: 'put', path: '/queries/:slug', summary: "Save a query by its slug: make it, or rewrite the caller's own; an empty query removes it. Named with a space, it is shared there as a view; with plans, its owner plans batches of it from Orchestrate's Plans", tag: 'items', params: ['slug'], body: { name: 'name', query: 'the query text', space: "a space the caller writes, by slug, to share it there as a view on its Work tab; absent, it is the caller's own" }, auth: 'user' });
  app.put('/queries/:slug', async (c) => {
    const b = await body(c, SavedBody);
    const slug = c.req.param('slug');
    const r = await writeSaved(ctx, principal(c), slug, `---\n${b.name ? `name: ${b.name}\n` : ''}${b.space ? `space: ${b.space}\n` : ''}${b.plans === undefined ? '' : `plans: ${b.plans}\n`}---\n\n${b.query}`);
    return c.json({ ...r, url: savedLink(ctx, slug) }, r.status === 'created' ? 201 : 200);
  });

  return app;
}
