/**
 * The Goals place (`/goals`, VAN-5054): goals across every workspace the
 * reader may see, cut by their own scopes, as a table. The address names
 * the cut, the year, the view, and the filter; what it leaves out is the
 * place's own choice.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { badRequest, unauthorized } from '../http.ts';
import { sendPage } from './app-page.ts';
import { GOALS, goalsPlaceModel } from './goals-place-model.ts';

export function goalsPlaceRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get(GOALS, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const asked = c.req.query('year');
    if (asked !== undefined && !/^\d{4}$/.test(asked)) throw badRequest('a year is four digits, 2000 to 2100');
    const m = await goalsPlaceModel(ctx, p, { cut: c.req.query('cut') || undefined, ...(asked ? { year: Number(asked) } : {}), view: c.req.query('view') || undefined, query: c.req.query('query') || undefined });
    ctx.log.debug('goals.render', { userId: p.userId, cut: m.cuts.find((x) => x.on)?.id, year: m.year, goals: m.list.source.total });
    return sendPage(ctx, c, { title: 'Goals', place: { kind: 'goals' }, crumbs: [{ label: 'Goals' }], view: { kind: 'goals-place', ...m } });
  });
  return app;
}
