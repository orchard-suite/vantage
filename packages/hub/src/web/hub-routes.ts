/**
 * The Control room (VAN-5048 point 6): Hub in the rail for admins and org
 * readers, at /hub. An admin acts from it; an org reader reads it. The old
 * admin Overview at /admin sends here.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { opensHub } from '../authz.ts';
import { forbidden, unauthorized } from '../http.ts';
import { sendPage } from './app-page.ts';
import { hubFacts } from './hub-map-data.ts';
import { hubMapModel } from './hub-map.ts';

export const HUB = '/hub';

export function hubRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get(HUB, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    if (!opensHub(p)) throw forbidden('the Control room is for admins and org readers');
    const model = hubMapModel(await hubFacts(ctx, p.orgId), p.admin);
    ctx.log.debug('hub.render', { userId: p.userId, boxes: model.boxes.length, needs: model.needs.length });
    return sendPage(ctx, c, { title: 'Control room', place: { kind: 'hub' }, crumbs: [{ label: 'Hub' }, { label: 'Control room' }], view: { kind: 'hub', ...model } });
  });
  return app;
}
