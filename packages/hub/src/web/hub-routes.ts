/**
 * The Control room at /hub: the first page of Admin (VAN-5075 point 6),
 * which every system role opens from their menu (VAN-2034). It sits beside
 * Admin's nav, which opens every room; each acts in a room as the roles
 * table says. The old admin Overview at /admin sends here.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { can, opensHub, overrides } from '../roles.ts';
import { forbidden, unauthorized } from '../http.ts';
import { ADMIN_CRUMB, sendSettings } from './settings-send.ts';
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
    return sendSettings(ctx, c, p, { title: 'Control room', on: { admin: 'control' }, crumbs: [ADMIN_CRUMB, { label: 'Control room' }], wide: true, view: { kind: 'hub', ...model } });
  });
  return app;
}
