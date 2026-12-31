/**
 * The agent templates on an item (ORC-0060): any template the catalog lets
 * the reader use may run any item (ORC-0077 point 10), and Start runs it as
 * a conversation on one, or on a machine of the reader's own.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { startOffer, startOnItem } from '../sprout/item-start.ts';
import { findItem } from '../tracking/access.ts';
import { markedSummary } from '../sprout/marks.ts';

const StartBody = z.object({ template: z.string().trim().min(1).max(120).optional(), builder: z.string().trim().min(1).max(120).optional(), host: z.string().trim().min(1).max(200).optional() }).strict();

export function templateRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/items/:item/templates', summary: "Where a run of the item may go for the reader (ORC-0077 point 10): each builder its space takes that they may use, on the shared host, or, where it takes none, every agent they may use, and each machine of theirs named as a host; the one Start takes with no pick, its space's default builder, the template its kind names, else their first machine; why there is none; and their conversations about it. Empty picks for a reader who may not start it", tag: 'templates', params: ['item'], auth: 'viewer', responses: { '200': '{ picks: [{ host, template?, builder?, title }], default?, says?, runs? }' } });
  app.get('/items/:item/templates', async (c) => {
    const p = principal(c);
    return c.json((await startOffer(ctx, p, await findItem(ctx, p, c.req.param('item')))) ?? { picks: [] });
  });
  reg.add({ method: 'post', path: '/items/:item/start', summary: "Start the item, as its owner (ORC-0077 points 10 and 11): a conversation on it, whose first message the hub sends, so it acts from go. It runs as the builder named, or on the template named, on the shared host, or on the machine of the reader's own named as host; with none, as the default builder of its area, its space, or its department, else on the template the item's kind names, else the reader's first machine. The item has one run: one at work, or waiting on its person's reply, is answered as it stands, with started false; one that rests between turns is woken with the hub's next message, with started false and resumed true; one that never ran a turn is ended, and a fresh one opens where it was, with started true. An owner who may not start builders in the item's space asks with the same call: no conversation opens, and asked names whoever may say yes", tag: 'templates', params: ['item'], body: { builder: 'a builder the item\'s space takes, by name', template: 'an agent template the reader may use, by name', host: 'sandbox, or a machine the reader named as a host' }, auth: 'author', responses: { '200': '{ conversation?, started, resumed?, asked?, line }' } });
  app.post('/items/:item/start', async (c) => {
    const p = principal(c);
    const r = await startOnItem(ctx, p, c.req.param('item'), { ...(await body(c, StartBody)), press: true });
    return c.json({ ...(r.row ? { conversation: await markedSummary(ctx, p, r.row) } : {}), started: r.started, ...(r.asked ? { asked: r.asked } : {}), ...(r.resumed ? { resumed: true } : {}), line: r.line });
  });
  return app;
}
