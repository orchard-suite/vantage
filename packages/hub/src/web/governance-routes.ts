/**
 * The Governance screen's route, at /governance (VAN-3091): admins and
 * stewards change it, org readers read it, and anyone else is refused.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AgentSetup } from '../agents.ts';
import type { HomeUser } from './home.ts';
import { memberWorkspaces } from '../authz.ts';
import { unauthorized } from '../http.ts';
import { appPage } from './frame.ts';
import { frameWorkspaces } from './home.ts';
import { homeDocuments } from './home-data.ts';
import { governanceView } from '../scopes/governance-write.ts';
import { GOVERNANCE_SCRIPT, governanceHtml } from './governance-page.ts';

export function governanceRoutes(ctx: AppContext, frameUser: (p: Principal) => Promise<HomeUser>, agents: AgentSetup): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get('/governance', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const view = await governanceView(ctx, p);
    const workspaces = await memberWorkspaces(ctx.db, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, await homeDocuments(ctx.dbRead, workspaces, p.userId), p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title: 'Governance', nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'home' }, agents, body: governanceHtml(view) }, view.governs.length || view.admin ? GOVERNANCE_SCRIPT : ''));
  });
  return app;
}
