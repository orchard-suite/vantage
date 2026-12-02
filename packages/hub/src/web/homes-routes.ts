/**
 * The pages every signed-in person reads beside the workspaces (VAN-3093):
 * the standards library at /standards and /standards/<scope>, and a
 * department's front page at /scopes/<scope>.
 */
import { Hono, type Context } from 'hono';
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
import { libraryIndex, libraryPage } from '../standards/library.ts';
import { frontPage } from '../scopes/homes.ts';
import { frontHtml, libraryHtml } from './standards-library-page.ts';

export function homesRoutes(ctx: AppContext, frameUser: (p: Principal) => Promise<HomeUser>, agents: AgentSetup): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const page = async (c: Context<HubEnv>, p: Principal, title: string, body: string): Promise<Response> => {
    const workspaces = await memberWorkspaces(ctx.db, p);
    const { spaces, shared, starred } = frameWorkspaces(workspaces, await homeDocuments(ctx.dbRead, workspaces, p.userId), p.userId);
    const csrf = c.get('csrf');
    return c.html(appPage({ title, nonce: c.get('nonce'), ...(csrf ? { csrf } : {}), user: await frameUser(p), workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'home' }, agents, body }));
  };
  const signedIn = (c: Context<HubEnv>): Principal => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    return p;
  };

  app.get('/standards', async (c) => {
    const p = signedIn(c);
    return page(c, p, 'Standards library', libraryHtml(await libraryIndex(ctx, p)));
  });
  app.get('/standards/:scope', async (c) => {
    const p = signedIn(c);
    const one = await libraryPage(ctx, p, c.req.param('scope'));
    return page(c, p, `Standards: ${one.scope.name}`, libraryHtml(await libraryIndex(ctx, p), one));
  });
  app.get('/scopes/:scope', async (c) => {
    const p = signedIn(c);
    const f = await frontPage(ctx, p, c.req.param('scope'));
    return page(c, p, f.scope.name, frontHtml(f));
  });
  return app;
}
