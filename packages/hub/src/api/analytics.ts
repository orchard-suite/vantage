/**
 * Analytics over HTTP (VAN-3081): the same text the text space answers at
 * `analytics/<zoom>`, so a module, a person, and an agent read one answer.
 * `p` names the lens: `mine`, `week:YYYY-MM-DD`, and one breakdown.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { analyticsThing } from '../analytics/text.ts';

export function analyticsRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/analytics/:zoom', summary: "A week of counted facts as text (VAN-3081): runs and their items, items shipped and claim to shipped by size, releases, items that came back, and how long asks and approvals waited, by day, agent, person, scope, and workspace, counted only over workspaces the caller may open. The zoom is a workspace slug, a scope id, ~ for every workspace the caller belongs to, or estate for org admins and org readers; p=mine,week:YYYY-MM-DD,agents names the lens, the week under way and everyone's by default", tag: 'analytics', params: ['zoom'], query: ['p'], auth: 'user', responses: { '200': '{ address, text }', '403': 'estate, read by someone who is neither an org admin nor an org reader' } });
  app.get('/analytics/:zoom', async (c) => {
    const zoom = c.req.param('zoom');
    const part = c.req.query('p') || undefined;
    return c.json({ address: `analytics/${zoom}${part ? `#${part}` : ''}`, text: await analyticsThing(ctx, principal(c), zoom, part) });
  });
  return app;
}
