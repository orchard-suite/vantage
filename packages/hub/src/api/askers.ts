/** The people who ask for a request (VAN-3155 point 3): join one in place of filing the same thing again, or add a person to it. */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import { join } from '../tracking/asker-join.ts';
import { rateIt } from '../tracking/rating.ts';
import { COMMENT_MAX, STARS } from '../tracking/rating-shape.ts';
import { body, principal } from './common.ts';
import { idempotencyKey } from './items.ts';
import type { OpenApiRegistry } from './openapi.ts';

const JoinBody = z.object({ person: z.string().trim().min(1).max(254).optional() }).strict();
const RatingBody = z.object({ stars: z.number().int().min(1).max(STARS.length), text: z.string().trim().max(COMMENT_MAX).optional() }).strict();

export function askerRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'post', path: '/items/:item/askers', summary: 'join: ask for an open request too, in place of filing the same thing again; or add a person who may file in its space, by one of its askers or its team. Each asker follows it, writes public notes on it, and hears each step (VAN-3155)', tag: 'items', params: ['item'], body: { person: 'optional: the email of the person to add; the caller joins when it is left out' }, auth: 'viewer', responses: { '403': 'the request is private, or the caller may not add people to it', '409': 'the request is closed' } });
  app.post('/items/:item/askers', async (c) => {
    const { person } = await body(c, JoinBody);
    const a = await join(ctx, principal(c), c.req.param('item'), person ?? true, idempotencyKey(c));
    return c.json({ status: a.status, key: a.key, line: a.line });
  });
  reg.add({ method: 'post', path: '/items/:item/rating', summary: 'rate: how a solved request went, from 1 to 5, by one of its askers who said it is solved, on a desk that asks for a rating (VAN-3223). Once for each time they were asked', tag: 'items', params: ['item'], body: { stars: '1 to 5, where 5 is very well', text: 'optional: what they add, in their own words' }, auth: 'viewer', responses: { '403': 'an agent or an app asked', '409': 'the caller is asked for no rating' } });
  app.post('/items/:item/rating', async (c) => {
    const a = await rateIt(ctx, principal(c), c.req.param('item'), await body(c, RatingBody), idempotencyKey(c));
    return c.json({ status: a.status, key: a.key, line: a.line });
  });
  return app;
}
