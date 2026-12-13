/**
 * Start, from an item's page (ORC-1025): a person orders the item in a
 * browser, as the last goal of their open order for its program.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { badRequest } from '../http.ts';
import { body, principal } from './common.ts';
import { startFromPage } from '../tracking/order-start.ts';

const StartBody = z.object({ seat: z.string().trim().min(1).max(120).optional() }).strict();

export function orderRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'post', path: '/items/:item/start', summary: "Order the item, as its owner (ORC-1025): it becomes the last goal of your open order for its program at that seat, or a new order opens with it. seat is machine (the default), which wakes the conversation you named on your machine for the program, or an agent template the item offers. With no conversation named, it says so and names the templates. Sent twice with one Idempotency-Key, it lands once", tag: 'orders', params: ['item'], body: { seat: 'machine, or an agent template by name' }, auth: 'author', responses: { '200': '{ status, key, line }' } });
  app.post('/items/:item/start', async (c) => {
    const k = c.req.header('idempotency-key')?.trim();
    if (!k || k.length > 200) throw badRequest('a start carries an Idempotency-Key header of at most 200 characters, so one sent twice lands once');
    const r = await startFromPage(ctx, principal(c), c.req.param('item'), (await body(c, StartBody)).seat, k);
    return c.json({ status: r.status, key: r.key, line: r.line });
  });
  return app;
}
