/** Where an epic stands among the others (web/epic-route.ts): its page holds the epics on its way, and reads the rest here when a person looks further out. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { findReadable } from '../tracking/access.ts';
import type { HubEnv } from '../web/env.ts';
import { epicsAround } from '../web/epic-route.ts';
import { badRequest, notFound } from '../http.ts';
import { principal } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

const SPAN = z.object({ span: z.enum(['program', 'all']).default('program') });

export function aroundRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/items/:item/around', summary: "The epics around an epic: every one of its program with each part's area of the product, or with `span=all` every one of the programs the caller works in, and which waits on which", tag: 'items', params: ['item'], query: ['span'], auth: 'user', responses: { '200': 'the epics, each with where its parts stand, and the waits between them', '404': 'no such item, or one that is no epic' } });
  app.get('/items/:item/around', async (c) => {
    const p = principal(c);
    const q = SPAN.safeParse(c.req.query());
    if (!q.success) throw badRequest('span must be program or all');
    const map = await epicsAround(ctx, p, await findReadable(ctx, p, c.req.param('item')), q.data.span);
    if (!map) throw notFound('epic');
    return c.json(map);
  });
  return app;
}
