/**
 * Runs over HTTP (VAN-3074): the same text the text space answers at
 * `runs/<scope>` and `runs/<run>`, so a module, a person, and an agent
 * read one answer. `w` names a window for a scope, `events` reads a run's
 * events on from a position.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { runsThing } from '../tracking/runs-text.ts';

export function runRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/runs/:id', summary: "Agent runs as text (VAN-3074). A scope id or a workspace slug answers its runs in a window (~ every workspace the caller may open; estate every workspace, for org admins and org readers, VAN-3081), newest first, a page of twenty, naming the window before and after and the read that goes on; w=day:YYYY-MM-DD or week:YYYY-MM-DD names the window (today by default), with ,before:<instant> to read on and mine, for the caller's own runs alone. A run's id answers the run whole: hand-out, agent, machine, items with size, time taken, release, and proof, items filed, and events with claim renewals folded; events=<position> reads its events on", tag: 'items', params: ['id'], query: ['w', 'events'], auth: 'user', responses: { '200': '{ address, text }' } });
  app.get('/runs/:id', async (c) => {
    const id = c.req.param('id');
    const events = c.req.query('events');
    const part = events !== undefined ? `events@${events}` : c.req.query('w') || undefined;
    return c.json({ address: `runs/${id}${part ? `#${part}` : ''}`, text: await runsThing(ctx, principal(c), id, part) });
  });
  return app;
}
