/**
 * What the Control room asks for past its own page (VAN-5048): a sheet of
 * one person, one tool, or one part of the hub, read when it opens; and
 * tools given and taken through the Toolshed, each with its way back.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { HubEnv } from '../web/env.ts';
import type { AppContext } from '../context.ts';
import { notFound } from '../http.ts';
import { requireRoom } from '../roles.ts';
import { giveTools, undoTools } from '../toolshed/give.ts';
import { openPerson, openTool } from '../web/admin-pane/open.ts';
import { joinName, namesSheet } from '../web/admin-pane/names.ts';
import { partSheet } from '../web/admin-pane/part-sheets.ts';
import { PARTS } from '../web/admin-pane/shape.ts';
import { ADDED_MAX, tellAdmins, TOOL_ID } from '../admin-desk/report.ts';
import { body, principal } from './common.ts';
import type { OpenApiRegistry } from './openapi.ts';

const Ref = z.string().trim().min(1).max(200);
const Tools = z.array(Ref).min(1).max(100);
const GiveSchema = z
  .object({ who: z.array(Ref).min(1, 'say who').max(100), give: Tools.optional(), take: z.union([z.literal('all'), Tools]).optional() })
  .strict()
  .refine((b) => b.give || b.take, 'say which tools to give or take');
const SendSchema = z.object({ text: z.string().max(ADDED_MAX).optional() }).strict();

export function adminPaneRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const sheet = 'What it holds past the Control room itself: a sentence, its acts, and its rows';
  reg.add({ method: 'get', path: '/admin/pane/person/:user', summary: `One person's sheet of the Control room. ${sheet}`, tag: 'admin', params: ['user'], auth: 'admin' });
  app.get('/admin/pane/person/:user', async (c) => c.json(await openPerson(ctx, principal(c), c.req.param('user'))));
  reg.add({ method: 'get', path: '/admin/pane/tool/:tool', summary: `One tool's sheet of the Control room. ${sheet}`, tag: 'admin', params: ['tool'], auth: 'admin' });
  app.get('/admin/pane/tool/:tool', async (c) => c.json(await openTool(ctx, principal(c), c.req.param('tool').toLowerCase())));
  reg.add({ method: 'post', path: '/admin/pane/tool/:tool/send', summary: 'Send a tool that gives trouble on to the space that takes what people report (VAN-3225), as a request of the admin who sends it. Nothing sends one by itself', tag: 'admin', params: ['tool'], body: { text: 'what to add, in your own words' }, auth: 'admin' });
  app.post('/admin/pane/tool/:tool/send', async (c) => {
    const p = requireRoom(principal(c), 'sprout', 'act');
    const tool = c.req.param('tool').toLowerCase();
    if (!TOOL_ID.test(tool)) throw notFound('that tool');
    return c.json(await tellAdmins(ctx, p, { tool, ...(await body(c, SendSchema)), sentOn: true }));
  });
  reg.add({ method: 'get', path: '/admin/pane/part/:part', summary: `One part of the hub, as the Control room opens it: ${PARTS.join(', ')}. ${sheet}`, tag: 'admin', params: ['part'], auth: 'admin' });
  app.get('/admin/pane/part/:part', async (c) => {
    const p = principal(c);
    requireRoom(p, 'health', 'read');
    const id = PARTS.find((x) => x === c.req.param('part'));
    if (!id) throw notFound('that part');
    return c.json(await partSheet(ctx, p, id));
  });

  reg.add({ method: 'get', path: '/admin/pane/names', summary: "The names an issue tracker's import left, which the admin area counts as nobody, each with whom it looks like", tag: 'admin', auth: 'admin' });
  app.get('/admin/pane/names', async (c) => c.json(await namesSheet(ctx, principal(c))));
  reg.add({ method: 'get', path: '/admin/pane/names/:user', summary: 'The same names, with one of them first', tag: 'admin', params: ['user'], auth: 'admin' });
  app.get('/admin/pane/names/:user', async (c) => c.json(await namesSheet(ctx, principal(c), c.req.param('user'))));
  reg.add({ method: 'post', path: '/admin/pane/names/:user/join', summary: 'Join an imported name to the person it is: what is filed under it becomes their work. A System admin or a Platform admin', tag: 'admin', params: ['user'], body: { person: "the person's address or id" }, auth: 'admin' });
  app.post('/admin/pane/names/:user/join', async (c) => {
    const { person } = await body(c, z.object({ person: Ref }).strict());
    return c.json(await joinName(ctx, principal(c), c.req.param('user'), person));
  });

  reg.add({ method: 'post', path: '/admin/tools', summary: "Give tools to people and teams, or take them back, through the estate's Toolshed; a Platform admin only. A team the estate's directory keeps is given it as that group", tag: 'admin', body: { who: 'user:<id>, team:<slug>, or a sign-in address, as a list', give: 'tool ids', take: 'tool ids, or "all"' }, auth: 'admin' });
  app.post('/admin/tools', async (c) => {
    const b = await body(c, GiveSchema);
    return c.json(await giveTools(ctx, principal(c), { who: b.who, ...(b.give ? { give: b.give } : {}), ...(b.take ? { take: b.take } : {}) }));
  });
  reg.add({ method: 'post', path: '/admin/tools/undo/:change', summary: 'Put back what one give or take of tools changed; a Platform admin only', tag: 'admin', params: ['change'], auth: 'admin' });
  app.post('/admin/tools/undo/:change', async (c) => c.json(await undoTools(ctx, principal(c), c.req.param('change'))));
  return app;
}
