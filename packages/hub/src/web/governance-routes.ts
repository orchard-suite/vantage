/**
 * The Governance screen's route, at /governance (VAN-3091): admins and
 * stewards change it, org readers read it, and anyone else is refused.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { unauthorized } from '../http.ts';
import { governanceView } from '../scopes/governance-write.ts';
import { governanceModel } from './governance-page.ts';
import { sendPage } from './app-page.ts';

export function governanceRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get('/governance', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    return sendPage(ctx, c, { title: 'Governance', place: { kind: 'home' }, view: { kind: 'governance', ...governanceModel(await governanceView(ctx, p)) } });
  });
  return app;
}
