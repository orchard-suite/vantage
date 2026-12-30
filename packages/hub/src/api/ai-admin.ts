/**
 * The model's spend, for admins: each person's use by month and model, what
 * each person and the whole organization may spend, Sprout's settings form,
 * and Sprout's use as CSV.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal, who } from './common.ts';
import { requireRoom } from '../roles.ts';
import { badRequest } from '../http.ts';
import { audit } from '../audit.ts';
import { clearPersonLimits, orgLimits, OrgLimitsSchema, personLimits, PersonLimitsSchema, setOrgLimits, setPersonLimits } from '../revise/limits.ts';
import { monthlyTotals, usageCsv, usageForMonth } from '../revise/usage.ts';
import { monthKey, monthStart, parseMonth } from '../day.ts';
import { sproutUseCsv } from '../web/admin-sprout-data.ts';
import { readsPeople } from '../web/friction-room-data.ts';
import { saveSproutForm, SproutFormSchema } from '../web/sprout-form.ts';

export function aiAdminRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  const askedMonth = (q: string | undefined): Date => {
    if (q === undefined) return monthStart(new Date());
    const m = parseMonth(q);
    if (!m) throw badRequest('month is YYYY-MM');
    return m;
  };

  reg.add({ method: 'get', path: '/admin/ai-usage', summary: "Each person's use of the model in one month of the hub's time zone (default this one), in tokens and US dollars, split by model, the biggest spender first, with the organization's totals for the 12 months up to it", tag: 'admin', query: ['month'], auth: 'admin' });
  app.get('/admin/ai-usage', async (c) => {
    const p = requireRoom(principal(c), 'money', 'read');
    const month = askedMonth(c.req.query('month'));
    const [people, months] = await Promise.all([usageForMonth(ctx.db, p.orgId, month), monthlyTotals(ctx.db, p.orgId, month, 12)]);
    return c.json({ month: monthKey(month), people, months });
  });

  reg.add({ method: 'get', path: '/admin/ai-usage.csv', summary: 'The same month as CSV, one line per person and model', tag: 'admin', query: ['month'], auth: 'admin' });
  app.get('/admin/ai-usage.csv', async (c) => {
    const p = requireRoom(principal(c), 'money', 'read');
    const month = askedMonth(c.req.query('month'));
    const key = monthKey(month);
    return c.body(usageCsv(key, await usageForMonth(ctx.db, p.orgId, month)), 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="vantage-revisions-${key}.csv"` });
  });

  reg.add({ method: 'put', path: '/admin/sprout-settings', summary: "Save Sprout's settings from the admin's form (VAN-5048 point 4): the fields it holds are written into the text at sprout, the rest of the text left as it was, through the same check and audit an agent's write takes", tag: 'admin', auth: 'admin', body: { version: 'the version of sprout the form was read at', web: '{on, allow, block}', desk_read: '{on, usd_max}', limits: '{daily_usd, monthly_usd, org_monthly_usd}, each null for none', keep_days: 'days, or null to leave it', persona: 'the default persona', skills: '{workspaces, chief}', seat: '{name, usd_month, bought, not_renewed}' }, responses: { '409': 'the settings changed since the form was read' } });
  app.put('/admin/sprout-settings', async (c) => {
    const p = requireRoom(principal(c), 'sprout', 'act');
    return c.json(await saveSproutForm(ctx, p, await body(c, SproutFormSchema)));
  });

  reg.add({ method: 'get', path: '/admin/sprout-use.csv', summary: "Sprout's turns in a month as CSV, one line per day, space, and model, with tokens and US dollars, and per person for a reader who may see numbers about a person; counts only, never a conversation", tag: 'admin', query: ['month'], auth: 'admin' });
  app.get('/admin/sprout-use.csv', async (c) => {
    const p = requireRoom(principal(c), 'sprout', 'read');
    const key = monthKey(askedMonth(c.req.query('month')));
    return c.body(await sproutUseCsv(ctx, p.orgId, key, readsPeople(p)), 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="vantage-sprout-${key}.csv"` });
  });

  reg.add({ method: 'get', path: '/admin/ai-limits', summary: "What the model may spend, in US dollars: each person's default daily and monthly limit, the organization's monthly limit, and the people with limits of their own", tag: 'admin', auth: 'admin' });
  app.get('/admin/ai-limits', async (c) => {
    const p = requireRoom(principal(c), 'money', 'read');
    const [defaults, people] = await Promise.all([orgLimits(ctx.db, ctx.config, p.orgId), personLimits(ctx.db, p.orgId)]);
    return c.json({ defaults, people });
  });

  reg.add({ method: 'put', path: '/admin/ai-limits', summary: "Set each person's default daily and monthly limit and the organization's monthly limit, in US dollars; null is no limit. With a limit for the organization, each person's monthly limit is set and below it", tag: 'admin', body: { dailyUsd: 'US dollars or null', monthlyUsd: 'US dollars or null', orgMonthlyUsd: 'US dollars or null' }, auth: 'admin' });
  app.put('/admin/ai-limits', async (c) => {
    const p = requireRoom(principal(c), 'money', 'act');
    const input = await body(c, OrgLimitsSchema);
    const before = await orgLimits(ctx.db, ctx.config, p.orgId);
    await setOrgLimits(ctx.db, p.orgId, p.userId, input);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'ai.limits.set', surface: p.surface, target: `org:${p.orgId}`, details: { before, after: input } });
    return c.json({ defaults: await orgLimits(ctx.db, ctx.config, p.orgId) });
  });

  reg.add({ method: 'put', path: '/admin/ai-limits/users/:user', summary: "Set one person's own daily and monthly limit in US dollars (left out or null keeps the default; a monthly limit sits below the organization's), or block them", tag: 'admin', params: ['user'], body: { dailyUsd: 'US dollars or null', monthlyUsd: 'US dollars or null', blocked: 'true or false' }, auth: 'admin' });
  app.put('/admin/ai-limits/users/:user', async (c) => {
    const p = requireRoom(principal(c), 'money', 'act');
    const input = await body(c, PersonLimitsSchema);
    const before = (await personLimits(ctx.db, p.orgId)).find((l) => l.userId === c.req.param('user')) ?? null;
    await setPersonLimits(ctx.db, p.orgId, c.req.param('user'), p.userId, input);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'ai.limits.user.set', surface: p.surface, target: `user:${c.req.param('user')}`, details: { before, after: input } });
    return c.json({ people: await personLimits(ctx.db, p.orgId) });
  });

  reg.add({ method: 'delete', path: '/admin/ai-limits/users/:user', summary: 'Put a person back on the default limits', tag: 'admin', params: ['user'], auth: 'admin', responses: { '204': 'cleared' } });
  app.delete('/admin/ai-limits/users/:user', async (c) => {
    const p = requireRoom(principal(c), 'money', 'act');
    const before = (await personLimits(ctx.db, p.orgId)).find((l) => l.userId === c.req.param('user')) ?? null;
    await clearPersonLimits(ctx.db, p.orgId, c.req.param('user'));
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'ai.limits.user.clear', surface: p.surface, target: `user:${c.req.param('user')}`, details: { before } });
    return c.body(null, 204);
  });

  return app;
}
