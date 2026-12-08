/**
 * The pages every signed-in person reads beside the workspaces (VAN-3093):
 * the standards library at /standards and /standards/<scope>, a
 * department's front page at /scopes/<scope>, and every showcase the
 * reader may open at /showcases (VAN-3143).
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import { unauthorized } from '../http.ts';
import { libraryIndex, libraryPage } from '../standards/library.ts';
import { frontPage } from '../scopes/homes.ts';
import { frontView, libraryView } from './standards-library-page.ts';
import { sendPage } from './app-page.ts';
import { showcasesPage } from './showcases-page.ts';

export function homesRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const signedIn = (c: Context<HubEnv>): Principal => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    return p;
  };

  app.get('/standards', async (c) => {
    const p = signedIn(c);
    return sendPage(ctx, c, { title: 'Standards library', place: { kind: 'home' }, view: { kind: 'standards', ...libraryView(await libraryIndex(ctx, p)) } });
  });
  app.get('/standards/:scope', async (c) => {
    const p = signedIn(c);
    const one = await libraryPage(ctx, p, c.req.param('scope'));
    return sendPage(ctx, c, { title: `Standards: ${one.scope.name}`, place: { kind: 'home' }, crumbs: [{ label: 'Standards library', href: '/standards' }, { label: one.scope.name }], view: { kind: 'standards', ...libraryView(await libraryIndex(ctx, p), one) } });
  });
  app.get('/showcases', async (c) => {
    const p = signedIn(c);
    return sendPage(ctx, c, { title: 'Showcases', place: { kind: 'home' }, crumbs: [{ label: 'Showcases' }], view: { kind: 'showcases', ...(await showcasesPage(ctx, p, { from: Number(c.req.query('from') ?? 0) })) } });
  });
  app.get('/scopes/:scope', async (c) => {
    const p = signedIn(c);
    const f = await frontPage(ctx, p, c.req.param('scope'));
    return sendPage(ctx, c, { title: f.scope.name, place: { kind: 'home' }, view: { kind: 'scope-front', ...frontView(f) } });
  });
  return app;
}
