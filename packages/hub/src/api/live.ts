/**
 * Sprout's outside tools over HTTP (ORC-0067): the organization's switch on
 * each personal live template, an admin's check of one as themselves,
 * and the two read-backs the runtime takes
 * before a session holds a template: a switch, and the session itself;
 * and the read-back before it runs a Sprout seat (ORC-0071). A
 * workspace live template is an install, on the jobs API. The pages call
 * the same service.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { checkTool } from '../live/check.ts';
import { requireRoom } from '../roles.ts';
import { liveBack } from '../live/session.ts';
import { seatBack } from '../sprout/seats.ts';
import { sharedBack } from '../sprout/hosts.ts';
import { personalTools, setSwitch, switchBack, switchEvents, SwitchSchema } from '../live/switches.ts';

export function liveRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/switches', summary: "The personal live templates the catalog offers, each with the organization's switch: the version offered, whether it is on, the version switched, and who set it (admin; ORC-0067)", tag: 'jobs', auth: 'admin' });
  app.get('/switches', async (c) => c.json(await personalTools(ctx, principal(c))));

  reg.add({ method: 'put', path: '/switches/{template}', summary: "Turn a personal live template on for the whole organization, at the version the catalog offers, or off again (admin; ORC-0067). On names the version the admin read; when the catalog offers another by then, nothing is switched. A newer version serves nobody until it is switched on", tag: 'jobs', auth: 'admin', body: { on: 'true|false', version: 'the version to turn on, as GET /switches offers it' }, responses: { '409': 'the catalog offers another version now, or names none' } });
  app.put('/switches/:template', async (c) => c.json(await setSwitch(ctx, principal(c), c.req.param('template'), await body(c, SwitchSchema))));

  reg.add({ method: 'get', path: '/switches/{template}', summary: "One switch as the runtime reads it back before a session holds its template: the version switched, whether it is on, who set it, and with person whether it covers them. Only the runtime's own agent or an admin reads one; a template never switched is not found", tag: 'jobs', query: ['person'] });
  app.get('/switches/:template', async (c) => c.json(await switchBack(ctx, principal(c), c.req.param('template'), c.req.query('person'))));

  reg.add({ method: 'post', path: '/switches/{template}/check', summary: "Check as me (admin; VAN-5051): opens the admin's own live session, as a conversation would, and says whether the runtime holds the template's tools for them and their sign-in, or why not. The session ends at once; no product is called", tag: 'jobs', auth: 'admin' });
  app.post('/switches/:template/check', async (c) => c.json(await checkTool(ctx, principal(c), c.req.param('template'))));

  reg.add({ method: 'get', path: '/switches/{template}/history', summary: "A switch's history, oldest first: each time it was turned on or off, at which version, and by whom (admin)", tag: 'jobs', auth: 'admin' });
  app.get('/switches/:template/history', async (c) => {
    const p = requireRoom(principal(c), 'jobs', 'read');
    return c.json({ events: await switchEvents(ctx, p.orgId, c.req.param('template')) });
  });

  reg.add({ method: 'get', path: '/live/{id}', summary: "One live session as the runtime reads it back before it answers the session's secret: its person, whether it is open, the templates the hub gives them (each personal one, and each space one with the install that covers them), and the hub's own tools with what each sends out (ORC-0068). Only the runtime's own agent or an admin reads one", tag: 'jobs' });
  app.get('/live/:id', async (c) => c.json(await liveBack(ctx, principal(c), c.req.param('id'))));

  reg.add({ method: 'get', path: '/sprout/seats/{id}', summary: "One Sprout seat as the runtime reads it back before it runs its Claude Code (ORC-0071): its person, whether it still runs, and what it may spend on the model. Only the runtime's own agent or an admin reads one", tag: 'jobs' });
  app.get('/sprout/seats/:id', async (c) => c.json(await seatBack(ctx, principal(c), c.req.param('id'))));

  reg.add({ method: 'get', path: '/sprout/shared/{id}', summary: "One conversation on the shared host as the runtime reads it back before it opens a sandbox for it (ORC-0077): its person, whether it still runs there, and what its person may still spend on the model. Only the runtime's own agent or an admin reads one", tag: 'jobs' });
  app.get('/sprout/shared/:id', async (c) => c.json(await sharedBack(ctx, principal(c), c.req.param('id'))));

  return app;
}
