/** The hub's pulse over HTTP (VAN-5067 point 4): the card the top bar's pulse opens. The numbers in the bar itself come over each person's own stream. */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { pulseCard } from '../pulse/card.ts';

export function pulseRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/pulse', summary: "The whole hub's activity as totals (VAN-5067): the last hour in two-minute bars, how many builders and Sprout chats are at work and how many people are here (left out under five), today and yesterday by the half hour, what shipped, was decided, and was answered today, and the newest few things that happened. A thing is named only when the caller may open it; any other is a line with no name", tag: 'pulse', auth: 'user', responses: { '200': '{ now: { bars, builders, chats, people? }, today, yesterday, done: { shipped, decided, answered }, just: [{ at, what, builder, thing?: { key, title, href } }] }' } });
  app.get('/pulse', async (c) => c.json(await pulseCard(ctx, principal(c))));
  return app;
}
