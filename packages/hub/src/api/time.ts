/**
 * Time over HTTP (VAN-3095): a timesheet as the text space answers it at
 * `timesheet/<period>`, and the two acts the timesheet page takes, log and
 * copy from week, and a week's submission (VAN-3096): the act that sends
 * it, the published schema it is sent in, and the callback the time
 * system answers later through. Each goes through the same service the text verbs use,
 * so a person's page, a module, and an agent change time one way.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { logTime } from '../time/log.ts';
import { copyWeek, timesheetThing } from '../time/text.ts';
import { answerSubmission, submitWeek } from '../time/submit.ts';
import { weekOf } from '../time/sheet.ts';
import { HttpError } from '../http.ts';
import SCHEMA_V1 from '../time/time-submission-v1.json';

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const EntryInput = z
  .object({ day: DAY, hours: z.number(), item: z.string().min(1).optional(), category: z.string().min(1).optional(), program: z.string().min(1).optional(), line: z.string().min(1).optional(), note: z.string().optional() })
  .strict();

export function timeRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/time/sheets/:period', summary: "A timesheet as text (VAN-3095), the caller's by default: period is a day for the week (Sunday to Saturday) that holds it, or YYYY-MM for a month; person reads another person's, for a Platform admin", tag: 'time', params: ['period'], query: ['person'], auth: 'user', responses: { '200': '{ address, version, text }', '403': "another person's hours, read by someone who may not" } });
  app.get('/time/sheets/:period', async (c) => {
    const t = await timesheetThing(ctx, principal(c), c.req.param('period'), c.req.query('person') || undefined);
    return c.json({ address: t.address, version: t.version, text: t.text });
  });

  reg.add({ method: 'post', path: '/time/entries', summary: "Log the caller's time (VAN-3095): each entry sets the hours of an item or a category on a day, and 0 takes it back. An entry that says what the log holds writes nothing", tag: 'time', auth: 'user', body: { entries: '[{ day, hours, item | category, program?, line?, note? }]' }, responses: { '200': '{ logged: [line] }', '400': 'a day, hours, item, category, or line that does not read' } });
  app.post('/time/entries', async (c) => {
    const input = await body(c, z.object({ entries: z.array(EntryInput).min(1).max(200) }).strict());
    const entries = input.entries.map((e) => ({ day: e.day, hours: e.hours, ...(e.item ? { item: e.item.toUpperCase() } : {}), ...(e.category ? { category: e.category } : {}), ...(e.program ? { program: e.program } : {}), ...(e.line ? { line: e.line } : {}), ...(e.note?.trim() ? { note: e.note.trim() } : {}) }));
    return c.json({ logged: await logTime(ctx, principal(c), entries) });
  });

  reg.add({ method: 'post', path: '/time/copy', summary: "Copy the caller's entries from the week holding one day into the week holding another, each to the same weekday, where nothing is logged for that item or category that day", tag: 'time', auth: 'user', body: { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' }, responses: { '200': '{ logged: [line] }' } });
  app.post('/time/copy', async (c) => {
    const input = await body(c, z.object({ from: DAY, to: DAY }).strict());
    return c.json({ logged: await copyWeek(ctx, principal(c), input.from, input.to) });
  });

  reg.add({ method: 'post', path: '/time/submit', summary: "Submit the caller's week, the one holding day, to the endpoint the organization configures (VAN-3096); nothing is sent while submission is off. Answers what the time system said", tag: 'time', auth: 'user', body: { day: 'YYYY-MM-DD' }, responses: { '200': '{ said }', '403': 'submission is off', '502': 'the endpoint did not take it; nothing changed' } });
  app.post('/time/submit', async (c) => {
    const input = await body(c, z.object({ day: DAY }).strict());
    return c.json({ said: await submitWeek(ctx, principal(c), weekOf(input.day), 'submitted') });
  });

  reg.add({ method: 'get', path: '/time/schema/:version', summary: 'The JSON Schema of a time submission, by version (VAN-3096). A version once published never changes; a new one is published beside it', tag: 'time', params: ['version'], auth: 'none', responses: { '200': 'the JSON Schema', '404': 'no such version' } });
  app.get('/time/schema/:version', (c) => {
    if (c.req.param('version') !== '1') throw new HttpError(404, 'the published versions of the time submission schema are: 1');
    return c.json(SCHEMA_V1);
  });

  reg.add({ method: 'post', path: '/time/submissions/:id/status', summary: "The time system's later word on a submission: { status: approved | rejected | accepted, reason } with Authorization: Bearer <the submission's callback token>. A rejection carries its reason", tag: 'time', params: ['id'], auth: 'none', body: { status: 'approved | rejected | accepted', reason: 'why, for a rejection' }, responses: { '200': '{ status }', '400': 'a status it does not take, or a rejection with no reason', '404': 'no such submission for that token' } });
  app.post('/time/submissions/:id/status', async (c) => {
    const auth = c.req.header('authorization') ?? '';
    const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
    if (!token) throw new HttpError(401, "the callback takes the submission's own token: Authorization: Bearer <callback.token>");
    return c.json({ status: await answerSubmission(ctx, c.req.param('id'), token, await c.req.json().catch(() => undefined)) });
  });
  return app;
}
