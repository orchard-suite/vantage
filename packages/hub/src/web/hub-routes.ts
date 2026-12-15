/**
 * The Control room (VAN-5048 point 6): Hub in the rail for every system
 * role, at /hub (VAN-2034). Each opens every room from it, and acts in a
 * room as the roles table says. The old admin Overview at /admin sends here.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { can, opensHub, overrides } from '../roles.ts';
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
    if (!opensHub(p)) throw forbidden('the Control room is for System readers, System admins, and Platform admins');
    const model = hubMapModel(await hubFacts(ctx, p.orgId, p.userId, overrides(p)), can(p, 'changes', 'act'));
    ctx.log.debug('hub.render', { userId: p.userId, boxes: model.boxes.length, needs: model.needs.length });
    return sendPage(ctx, c, { title: 'Control room', place: { kind: 'hub' }, crumbs: [{ label: 'Hub' }, { label: 'Control room' }], view: { kind: 'hub', ...model } });
  });
  return app;
}
