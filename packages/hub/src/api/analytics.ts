/**
 * Analytics over HTTP (VAN-3081): the same text the text space answers at
 * `analytics/<zoom>`, so a module, a person, and an agent read one answer.
 * `p` names the lens: `mine`, `week:YYYY-MM-DD`, and one breakdown. The
 * same facts leave as summarised tables for an estate's Orrery datasets.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { analyticsThing } from '../analytics/text.ts';
import { TABLES, tableOf } from '../analytics/tables.ts';
import { utilizationThing } from '../time/utilization-text.ts';

export function analyticsRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/analytics/tables', summary: "The summarised tables Vantage publishes of its counted facts for an estate's Orrery datasets (VAN-3081, ORC-0053): each table's id, title, what it answers, and its columns with their types", tag: 'analytics', auth: 'user', responses: { '200': '{ tables: [{ id, title, about, columns }] }' } });
  app.get('/analytics/tables', (c) => c.json({ tables: TABLES.map((t) => ({ id: t.id, title: t.title, about: t.about, columns: t.columns })) }));
  reg.add({ method: 'get', path: '/analytics/tables/:id', summary: "One summarised table as { columns, rows }, each row its cells in the columns' order, for an Orrery dataset's runner to print (VAN-3081). It counts only workspaces the caller may open, so an automation token reads at its reach (VAN-2014); zoom narrows it to a workspace, a scope, or ~, and the estate is the default for Platform admins. weeks is how many weeks, the current one counted, from 1 to 52 (12 by default); the answer stays under 60,000 bytes by keeping the newest weeks that fit, and X-Vantage-Weeks says how many it kept of how many asked", tag: 'analytics', params: ['id'], query: ['zoom', 'weeks'], auth: 'user', responses: { '200': '{ columns, rows }', '404': 'no such table' } });
  app.get('/analytics/tables/:id', async (c) => {
    const weeks = c.req.query('weeks');
    const zoom = c.req.query('zoom');
    const t = await tableOf(ctx, principal(c), c.req.param('id'), { ...(zoom ? { zoom } : {}), ...(weeks ? { weeks: Number(weeks) } : {}) });
    c.header('X-Vantage-Weeks', `${t.weeks.kept} of ${t.weeks.asked}`);
    return c.json({ columns: t.columns, rows: t.rows });
  });
  reg.add({ method: 'get', path: '/utilization/:zoom', summary: "Hours from the organization's time system over capacity as text (VAN-3097): totals, each week, by program, and by person, beside the items shipped in the same window. Hours by person open only to the person, their manager, Platform admins, org readers, and analytics grant holders (VAN-3094). p=month:YYYY-MM or week:YYYY-MM-DD, and people or programs to read one whole; the month under way by default", tag: 'analytics', params: ['zoom'], query: ['p'], auth: 'user', responses: { '200': '{ address, text }', '403': 'estate, read by someone who is neither a Platform admin nor an org reader' } });
  app.get('/utilization/:zoom', async (c) => {
    const zoom = c.req.param('zoom');
    const part = c.req.query('p') || undefined;
    return c.json({ address: `utilization/${zoom}${part ? `#${part}` : ''}`, text: await utilizationThing(ctx, principal(c), zoom, part) });
  });
  reg.add({ method: 'get', path: '/analytics/:zoom', summary: "A week of counted facts as text (VAN-3081): runs and their items, items shipped and claim to shipped by size, releases, items that came back, and how long asks and approvals waited, by day, agent, person, scope, and workspace, counted only over workspaces the caller may open. The zoom is a workspace slug, a scope id, ~ for every workspace the caller belongs to, or estate for Platform admins and org readers; p=mine,week:YYYY-MM-DD,agents names the lens, the week under way and everyone's by default", tag: 'analytics', params: ['zoom'], query: ['p'], auth: 'user', responses: { '200': '{ address, text }', '403': 'estate, read by someone who is neither a Platform admin nor an org reader' } });
  app.get('/analytics/:zoom', async (c) => {
    const zoom = c.req.param('zoom');
    const part = c.req.query('p') || undefined;
    return c.json({ address: `analytics/${zoom}${part ? `#${part}` : ''}`, text: await analyticsThing(ctx, principal(c), zoom, part) });
  });
  return app;
}
