/** Any thing by any address it ever had, or by its permanent id (VAN-3045). */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { badRequest } from '../http.ts';
import { describe } from '../identity/describe.ts';

export function thingRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/things', summary: 'The thing an address names, by any address it ever had or x/<id>: its id, kind, address now, permanent link, and old addresses. One the reader cannot open answers 403 with who can grant access', tag: 'things', query: ['address'], auth: 'viewer', responses: { '403': 'it exists; details name the workspace and who can grant access', '410': 'it was deleted, and when' } });
  app.get('/things', async (c) => {
    const address = c.req.query('address');
    if (!address) throw badRequest('name the address: ?address=<workspace/document>, SHOP-2001, or x/<id>');
    return c.json(await describe(ctx, principal(c), address));
  });

  reg.add({ method: 'get', path: '/x/:id', summary: 'The thing a permanent id names, wherever it is now', tag: 'things', params: ['id'], auth: 'viewer', responses: { '403': 'it exists; details name the workspace and who can grant access', '410': 'it was deleted, and when' } });
  app.get('/x/:id', async (c) => c.json(await describe(ctx, principal(c), `x/${c.req.param('id')}`)));

  return app;
}
