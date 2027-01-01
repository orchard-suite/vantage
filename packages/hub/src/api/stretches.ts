/** How an item's builder worked (sprout/stretches.ts): the item's page holds it, and a chat and a page left open read it here as it grows. */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import { stretchesOf } from '../sprout/stretches.ts';
import { findReadable } from '../tracking/access.ts';
import type { HubEnv } from '../web/env.ts';
import { principal } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

export function stretchRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/items/:item/stretches', summary: "How the builder the hub runs for an item worked: each stretch from its start to its end with its steps, since when it was a long one, how often it started again, and what it waited on after it, in the caller's own terms. Empty for work no such builder took. It holds no cost", tag: 'items', params: ['item'], auth: 'user', responses: { '200': 'stretches', '404': 'no such item' } });
  app.get('/items/:item/stretches', async (c) => {
    const p = principal(c);
    return c.json({ stretches: await stretchesOf(ctx, p, await findReadable(ctx, p, c.req.param('item'))) });
  });
  return app;
}
