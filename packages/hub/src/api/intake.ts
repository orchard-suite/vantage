/** The requests filed on another hub for a space that no item there answers yet (VAN-3213), as a job on intake reads them. */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { badRequest } from '../http.ts';
import { requireWorkspace } from '../authz.ts';
import { waitingIn } from '../jobs/intake.ts';

export function intakeRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/intake', summary: "The requests filed on another hub for a space that no item there answers yet, oldest first, as its vantage-hub connectors' intake last read them (VAN-3213): each with its key there, its page, where it stands, who asked, its text, and the ticket the work it becomes links came-from. With key, that one alone. For the space's authors and its jobs", tag: 'jobs', query: ['workspace', 'key'], auth: 'author', responses: { '200': 'requests', '403': 'not an author of the space' } });
  app.get('/intake', async (c) => {
    const slug = c.req.query('workspace');
    if (!slug) throw badRequest('name the space whose intake to read, by its slug: `?workspace=<slug>`');
    const ws = await requireWorkspace(ctx.db, principal(c), slug, 'author');
    const key = c.req.query('key');
    const requests = (await waitingIn(ctx.db, ws.org_id, ws.id)).filter((r) => !key || r.key === key);
    return c.json({ workspace: ws.slug, requests, file: `For each: PUT /api/v1/items with the space's request kind, ref set to its key, and its words; then POST /api/v1/items/<new key>/links with {"rel": "came-from", "target": "<its ticket>"}` });
  });
  return app;
}
