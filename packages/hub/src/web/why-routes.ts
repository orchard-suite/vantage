/** Why something is believed, and what breaks if it is false (VAN-3221), at /why?of=<address>. */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { unauthorized } from '../http.ts';
import { whyPage } from './rests.ts';
import { sendPage } from './app-page.ts';

export function whyRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get('/why', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const view = await whyPage(ctx, p, c.req.query('of') ?? '');
    const name = view.of.key ?? view.of.name;
    return sendPage(ctx, c, { title: `Why ${name}`, place: { kind: 'home' }, crumbs: [{ label: name, ...(view.of.url ? { href: view.of.url } : {}) }, { label: 'Why' }], view: { kind: 'why', ...view } });
  });
  return app;
}
