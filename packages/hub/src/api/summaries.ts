/** Summarize with Sprout, on an item's page: a person asks, and the page reads how it stands (desk/summary.ts). */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import { askSummary, summaryOn } from '../desk/summary.ts';
import type { HubEnv } from '../web/env.ts';
import { principal } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

export function summaryRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({
    method: 'post',
    path: '/items/:item/summary',
    summary: "Sum an item up for the person who opened it: what it gives people, where it stands, and what is in its way. While the facts it was written from hold, everyone who sees the same facts gets the same words, with no model call. Else Sprout writes it in a few seconds, metered to the person, and GET with the ask reads it. It is kept beside the item and is no part of its history. A person's press only",
    tag: 'items',
    params: ['item'],
    auth: 'user',
    responses: { '200': 'said and at, or ask: the write to wait on', '404': 'no such item, or this hub has no Sprout' },
  });
  app.post('/items/:item/summary', async (c) => c.json(await askSummary(ctx, principal(c), c.req.param('item'))));
  reg.add({ method: 'get', path: '/items/:item/summary', summary: "An item's summary as it stands: the words that are still true for the caller and when they were written, or an empty object when none are. With ask, how that write stands. It never calls a model", tag: 'items', params: ['item'], query: ['ask'], auth: 'user', responses: { '200': 'said and at, or ask while it is written, or failed' } });
  app.get('/items/:item/summary', async (c) => c.json(await summaryOn(ctx, principal(c), c.req.param('item'), c.req.query('ask') || undefined)));
  return app;
}
