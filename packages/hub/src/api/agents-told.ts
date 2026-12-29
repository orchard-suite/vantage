/**
 * Agent templates over HTTP (ORC-2008): the runtime tells the hub which
 * exist, and an admin approves a version and says who may use each. The
 * Sprout room's Agents tab calls the same service.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { requireRoom } from '../roles.ts';
import { AccessSchema, givenTo, setAccess } from '../templates/access.ts';
import { AnnounceSchema, hearTemplates } from '../templates/announce.ts';
import { agentShelf } from '../templates/shelf.ts';
import { agentTemplates, approveTemplate, ApproveSchema, waits } from '../templates/store.ts';

export function agentRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'put', path: '/runtime/templates', summary: "The runtime tells the hub which agent templates exist (ORC-2008): its whole list, so one it leaves out is one it runs no more. Each has its version, the mark the runtime keeps that copy by, and reaches, a hash that changes when what its runs can touch does. A version that reaches no more than the approved one serves once its tests pass; any other waits for an admin, and the approved one serves on. Only the runtime's own agent tells it", tag: 'jobs', body: { templates: 'name, version, mark, reaches, and what the runtime says of each: title, owner, model, tested, identity, runs, covers, hosted, fits, settings, work, fence, after, repositories, reach, tools, and holds (each shelf tool it holds: tool, level, waits)', aside: 'name and why, for each template it holds and does not run', shelf: 'every tool on its shelf (ORC-1023), in words: id, description, authority, product (a host), product_decides (its gate cannot tell a read from a change), and levels, lowest first (name, description, changes, sends_out). Never an address, a scope, or a credential: the hub drops any it is sent' }, responses: { '200': '{ templates, moved, waiting }' } });
  app.put('/runtime/templates', async (c) => c.json(await hearTemplates(ctx, principal(c), await body(c, AnnounceSchema))));

  reg.add({ method: 'get', path: '/templates', summary: 'Every agent template the runtime runs (ORC-2008): the version it runs, the version approved and by whom, whether one waits for an admin, the shelf tools it holds, and who may use it. With them the shelf (ORC-1023): every tool an agent can hold, its product, and its levels, or null when the runtime has told none', tag: 'jobs', auth: 'admin' });
  app.get('/templates', async (c) => {
    const p = requireRoom(principal(c), 'jobs', 'read');
    const [all, given, shelf] = await Promise.all([agentTemplates(ctx.db, p.orgId), givenTo(ctx.db, p.orgId), agentShelf(ctx.db, p.orgId)]);
    return c.json({ templates: all.map((t) => ({ ...t, waits: waits(t), access: given.get(t.name) ?? [] })), shelf: shelf ?? null });
  });

  reg.add({ method: 'put', path: '/templates/{name}/access', summary: 'Give an agent to everyone, a team, or a person, or take it back (admin; ORC-2008). An agent is closed until it is given; the one Sprout runs on is open to everyone, and admins may use every one. Giving one no version of which was ever approved approves it, unless an agent gives it', tag: 'jobs', auth: 'admin', params: ['name'], body: { add: 'everyone, an email address, or team:<slug>', remove: 'the same' }, responses: { '200': 'who holds it now' } });
  app.put('/templates/:name/access', async (c) => c.json({ access: await setAccess(ctx, principal(c), c.req.param('name'), await body(c, AccessSchema)) }));

  reg.add({ method: 'post', path: '/templates/{name}/approve', summary: 'Approve the version of an agent the runtime runs now, so it serves everyone who may use it (admin; ORC-2008). It names the version and mark the admin read; when the runtime runs another copy by then, nothing is approved. An agent never approves one', tag: 'jobs', auth: 'admin', params: ['name'], body: { version: 'the version read', mark: 'its mark, as GET /templates gives it' }, responses: { '409': 'the runtime runs another copy now' } });
  app.post('/templates/:name/approve', async (c) => c.json(await approveTemplate(ctx, principal(c), c.req.param('name'), await body(c, ApproveSchema))));

  return app;
}
