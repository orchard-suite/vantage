/** The things of the estate's catalog an item may be about (VAN-3160), read as the caller each time: one by its kind and key, for the link on an item's page, and the ones a person's words find, for picking one. */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import { badRequest } from '../http.ts';
import { findThings, thingName } from '../catalog/thing.ts';
import type { HubEnv } from '../web/env.ts';
import { principal } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

const WORDS_MOST = 200;

export function catalogThingRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/catalog/things', summary: 'The things of the estate\'s catalog the words in q find, the closest first, as the caller may see them there; the hub keeps none of the answer', tag: 'items', query: ['q'], auth: 'user', responses: { '200': '{ things: [{ kind, kindTitle, key, title, href, about }] }; about is the target an about link takes', '404': 'this hub reads no catalog', '502': 'the catalog did not answer' } });
  app.get('/catalog/things', async (c) => {
    const p = principal(c);
    const q = (c.req.query('q') ?? '').trim();
    if (!q) throw badRequest('q is the words to find a thing by');
    return c.json({ things: await findThings(ctx, p, q.slice(0, WORDS_MOST)) });
  });

  reg.add({ method: 'get', path: '/catalog/things/:kind/:key', summary: 'One thing of the estate\'s catalog by name, as the caller sees it there now: its title and what kind of thing it is. The key keeps its slashes', tag: 'items', params: ['kind', 'key'], auth: 'user', responses: { '200': '{ kind, key, title, kindTitle, href }', '404': 'no such thing, or the caller may not see it there', '502': 'the catalog did not answer' } });
  app.get('/catalog/things/:kind/:key{.+}', async (c) => c.json(await thingName(ctx, principal(c), { kind: c.req.param('kind'), key: c.req.param('key') })));
  return app;
}
