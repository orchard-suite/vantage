/** Any thing by any address it ever had, or by its permanent id (VAN-3045). */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { badRequest } from '../http.ts';
import { describe } from '../identity/describe.ts';
import { readReorganization, reorganize, undoReorganization } from '../identity/reorganize.ts';

export function thingRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/things', summary: 'The thing an address names, by any address it ever had or x/<id>: its id, kind, address now, permanent link, and old addresses. One the reader cannot open answers 403 with who can grant access', tag: 'things', query: ['address'], auth: 'viewer', responses: { '403': 'it exists; details name the space and who can grant access', '410': 'it was deleted, and when' } });
  app.get('/things', async (c) => {
    const address = c.req.query('address');
    if (!address) throw badRequest('name the address: ?address=<workspace/document>, SHOP-2001, or x/<id>');
    return c.json(await describe(ctx, principal(c), address));
  });

  reg.add({ method: 'get', path: '/x/:id', summary: 'The thing a permanent id names, wherever it is now', tag: 'things', params: ['id'], auth: 'viewer', responses: { '403': 'it exists; details name the space and who can grant access', '410': 'it was deleted, and when' } });
  app.get('/x/:id', async (c) => c.json(await describe(ctx, principal(c), `x/${c.req.param('id')}`)));

  reg.add({ method: 'post', path: '/reorganizations', summary: 'Reorganize many things in one act (VAN-3045): each step moves a record (registry, number, category) or a document (space, slug). dryRun reports every move, every source it rewrites, and every source the caller cannot write. Applied, every link the index knows is rewritten once per source, old addresses stay aliases, one audit entry names the act, and its inverse is kept. A person applies it; an agent may only dry-run', tag: 'things', body: { steps: '[{ thing, workspace?, slug?, folder?, from?, drop?, before?, registry?, number?, category? }]', message: 'optional: for the history', dryRun: 'true reports and writes nothing' }, auth: 'author', responses: { '200': 'the report: moves, rewritten, cannot, hidden, inverse, and the id of the act', '403': 'an agent applying a plan' } });
  app.post('/reorganizations', async (c) => c.json(await reorganize(ctx, principal(c), await c.req.json())));

  reg.add({ method: 'get', path: '/reorganizations/:id', summary: 'One reorganization: who applied it, when, what it did, its inverse, and the act that undid it', tag: 'things', params: ['id'], auth: 'user' });
  app.get('/reorganizations/:id', async (c) => c.json(await readReorganization(ctx, principal(c), c.req.param('id'))));

  reg.add({ method: 'post', path: '/reorganizations/:id/undo', summary: 'Undo a reorganization by applying its inverse, as an act of its own; dryRun says what it would do', tag: 'things', params: ['id'], body: { dryRun: 'true reports and writes nothing' }, auth: 'author', responses: { '409': 'it was undone already' } });
  app.post('/reorganizations/:id/undo', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { dryRun?: unknown };
    return c.json(await undoReorganization(ctx, principal(c), c.req.param('id'), body.dryRun === true));
  });

  return app;
}
