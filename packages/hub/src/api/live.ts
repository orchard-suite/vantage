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
import { HttpError } from '../http.ts';
import { liveBack } from '../live/session.ts';
import { sharedBack } from '../sprout/shared-back.ts';
import { keepFiles, keptFiles } from '../sprout/kept-files.ts';
import { HeldSchema, holdHosted } from '../sprout/host-acts.ts';
import { toolProgress, ToolProgressSchema } from '../sprout/tool-progress.ts';
import { keepShownPicture, sharedAttachment, sharedMcp } from '../sprout/shared-tools.ts';
import { ATTACHMENT_MAX_BYTES } from '../sprout/contract.ts';
import { personalTools, setSwitch, switchBack, switchEvents, SwitchSchema } from '../live/switches.ts';

export function liveRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/switches', summary: "The personal live templates the runtime runs, each with the organization's switch: the version it runs, whether it is on, the version switched, and who set it (admin; ORC-0067)", tag: 'jobs', auth: 'admin' });
  app.get('/switches', async (c) => c.json(await personalTools(ctx, principal(c))));

  reg.add({ method: 'put', path: '/switches/{template}', summary: "Turn a personal live template on for the whole organization, at the version the runtime runs, or off again (admin; ORC-0067). On names the version the admin read; when the runtime runs another by then, nothing is switched. A newer version waits, and the one switched on serves until then", tag: 'jobs', auth: 'admin', body: { on: 'true|false', version: 'the version to turn on, as GET /switches offers it' }, responses: { '409': 'the runtime runs another version now' } });
  app.put('/switches/:template', async (c) => c.json(await setSwitch(ctx, principal(c), c.req.param('template'), await body(c, SwitchSchema))));

  reg.add({ method: 'get', path: '/switches/{template}', summary: "One switch as the runtime reads it back before a session holds its template: the version switched, whether it is on, who set it, with person whether it covers them, and with serves the copy of its template that runs, or why none does (ORC-2008). Only the runtime's own agent or an admin reads one; a template never switched is not found", tag: 'jobs', query: ['person'] });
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

  reg.add({ method: 'get', path: '/sprout/shared/{id}', summary: "One conversation on the shared host as the runtime reads it back before it opens a sandbox for it (ORC-0077): its person, the copy of its agent template that runs, or why none does (ORC-2008), whether it still runs there, what its person may still spend on the model, the model it runs on, the skills its person's spaces write, its stack of instructions (ORC-0080), and the builder it is. ?opening=1 says a session opens with that stack, so the hub never says a space's layer in it twice. Only the runtime's own agent or an admin reads one", tag: 'jobs', query: ['opening'] });
  app.get('/sprout/shared/:id', async (c) => c.json(await sharedBack(ctx, principal(c), c.req.param('id'), c.req.query('opening') === '1')));

  reg.add({ method: 'put', path: '/sprout/shared/{id}/files', summary: "Keep a quiet conversation's files on the shared host (ORC-0077 point 9): its sandbox's work folder as one zstd tar, in place of what was kept before. Only the runtime's own agent or an admin keeps them", tag: 'jobs', responses: { '200': 'kept, with its size', '413': 'too large' } });
  app.put('/sprout/shared/:id/files', async (c) => c.json({ bytes: await keepFiles(ctx, principal(c), c.req.param('id'), c.req.raw.body, Number(c.req.header('content-length') ?? '0')) }));

  reg.add({ method: 'get', path: '/sprout/shared/{id}/files', summary: "A conversation's kept files, as the runtime unpacks them into its new sandbox; 404 when none were kept", tag: 'jobs', responses: { '200': 'the zstd tar', '404': 'none kept' } });
  app.get('/sprout/shared/:id/files', async (c) => {
    const kept = await keptFiles(ctx, principal(c), c.req.param('id'));
    if (!kept) {
      c.set('absent', true);
      throw new HttpError(404, 'no files kept');
    }
    return new Response(kept.body, { headers: { 'content-type': 'application/zstd', 'content-length': String(kept.size) } });
  });

  reg.add({ method: 'post', path: '/sprout/shared/{id}/acts', summary: "Hold an act of a person's own conversation on the shared host for their Send (GRF-2014): the runtime's gate holds a served tool's act by its shape and hands the hub its inputs, which show as a card. Send hands them back to the runtime to make once; Cancel tells it to forget. Only the runtime's own agent or an admin holds one", tag: 'jobs', body: { act: "the runtime's id for the act", tool: 'the served tool', description: 'what the tool says of itself', inputs: 'the call: method, path, query, and body' }, responses: { '409': "a job's conversation, one no longer on the shared host, or one that holds too many cards" } });
  app.post('/sprout/shared/:id/acts', async (c) => c.json(await holdHosted(ctx, principal(c), c.req.param('id'), await body(c, HeldSchema))));

  reg.add({ method: 'post', path: '/sprout/shared/{id}/tools/{call}/progress', summary: "Tell the hub one fact of a slow tool's call in a person's own conversation on the shared host, which shows on a live card in place of the call's row (ORC-0085): once as the call begins, with how its card reads (card), then once for each step its product tells (step). call is the id the agent's runtime gave the call. Only the runtime's own agent or an admin tells one", tag: 'jobs', body: { card: 'tool, label, title, shows, as (sql, json, or text), limit and cap in milliseconds', step: 'message, progress, total, tone (ok, warn, or fail), rows, masked, preview of columns and rows' }, responses: { '409': 'a conversation no longer on the shared host' } });
  app.post('/sprout/shared/:id/tools/:call/progress', async (c) => c.json(await toolProgress(ctx, principal(c), c.req.param('id'), c.req.param('call'), await body(c, ToolProgressSchema))));

  reg.add({ method: 'get', path: '/sprout/shared/{id}/attachments/{file}', summary: "One file a person sent with a message of their conversation on the shared host, as the runtime puts it in the sandbox's work folder before the message goes in, or a picture a tool handed its agent (ORC-0063 point 11). Only the runtime's own agent or an admin takes one", tag: 'jobs', responses: { '404': 'no such file', '409': "a job's conversation, or one no longer on the shared host" } });
  app.get('/sprout/shared/:id/attachments/:file', async (c) => {
    const f = await sharedAttachment(ctx, principal(c), c.req.param('id'), c.req.param('file'));
    return new Response(f.bytes.slice(), { headers: { 'content-type': f.type, 'content-length': String(f.bytes.length) } });
  });

  reg.add({ method: 'post', path: '/sprout/shared/{id}/pictures', summary: "Keep a picture a tool handed the agent of a conversation on the shared host, before the event that names it (docs/host-contract.md, No bytes on the line): the body is the picture, its type the content type. Answers the file as the event names it, by its path here. Only the runtime's own agent or an admin keeps one", tag: 'jobs', responses: { '200': 'the file: name, type, size, and path', '413': 'too large', '415': 'not a picture the chat shows' } });
  app.post('/sprout/shared/:id/pictures', async (c) => {
    const size = Number(c.req.header('content-length') ?? '0');
    if (size > ATTACHMENT_MAX_BYTES.image) throw new HttpError(413, 'too large');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    return c.json(await keepShownPicture(ctx, principal(c), c.req.param('id'), c.req.header('content-type') ?? '', bytes));
  });

  reg.add({ method: 'post', path: '/sprout/shared/{id}/mcp', summary: "Sprout's own tools for a person's conversation on the shared host, as MCP over streamable HTTP, stateless (ORC-0063 point 11): what Sprout shows, and for a Platform admin's conversation the secret ask. The runtime's gate hands each call of the sandbox's agent here. Only the runtime's own agent or an admin calls them", tag: 'jobs', responses: { '409': "a job's conversation, or one no longer on the shared host" } });
  app.post('/sprout/shared/:id/mcp', async (c) => sharedMcp(ctx, principal(c), c.req.param('id'), c.req.raw));

  return app;
}
