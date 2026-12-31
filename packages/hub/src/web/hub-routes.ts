/**
 * The Control room at /hub (VAN-5048): the one page where an admin sees who
 * has what, what it costs, what fails, and what runs, and changes it there.
 * Every system role opens it from their menu (VAN-2034); each acts as the
 * roles table says. Whoever looks after a team opens it as that team alone. The page that was Admin's Overview sends here.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { unauthorized } from '../http.ts';
import { ADMIN_CRUMB, sendSettings } from './settings-send.ts';
import { openPane } from './admin-pane/open.ts';
import { HUB } from './admin-pane/paths.ts';

export function hubRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get(HUB, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const model = await openPane(ctx, p, c.req.query('month'));
    ctx.log.debug('hub.render', { userId: p.userId, people: model.people.length, needs: model.needs.length });
    return sendSettings(ctx, c, p, { title: 'Control room', on: { admin: 'control' }, wide: true, view: { kind: 'hub', ...model } });
  });
  return app;
}
