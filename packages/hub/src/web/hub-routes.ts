/**
 * The Control room at /hub (VAN-5048): the one page where an admin sees who
 * has what, what it costs, what fails, and what runs, and changes it there.
 * Every system role opens it from their menu (VAN-2034); each acts as the
 * roles table says. The page that was Admin's Overview sends here.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { opensHub } from '../roles.ts';
import { forbidden, unauthorized } from '../http.ts';
import { ADMIN_CRUMB, sendSettings } from './settings-send.ts';
import { paneModel } from './admin-pane/model.ts';
import { HUB } from './admin-pane/paths.ts';

export function hubRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get(HUB, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    if (!opensHub(p)) throw forbidden('the Control room is for System readers, System admins, and Platform admins');
    const model = await paneModel(ctx, p, c.req.query('month'));
    ctx.log.debug('hub.render', { userId: p.userId, people: model.people.length, needs: model.needs.length });
    return sendSettings(ctx, c, p, { title: 'Control room', on: { admin: 'control' }, crumbs: [ADMIN_CRUMB, { label: 'Control room' }], wide: true, view: { kind: 'hub', ...model } });
  });
  return app;
}
