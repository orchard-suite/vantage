/**
 * The Governance screen's old address, /governance (VAN-3091): it is the
 * Organization room's Who sets the rules tab now, for admins, org
 * readers, and stewards alike.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { orgHref } from './organization-paths.ts';

export function governanceRoutes(_ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get('/governance', (c) => c.redirect(orgHref({ tab: 'rules' }), 301));
  return app;
}
