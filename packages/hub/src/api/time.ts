/**
 * Time over HTTP (VAN-3095): a timesheet as the text space answers it at
 * `timesheet/<period>`, and the two acts the timesheet page takes, log and
 * copy from week. Each goes through the same service the text verbs use,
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

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const EntryInput = z
  .object({ day: DAY, hours: z.number(), item: z.string().min(1).optional(), category: z.string().min(1).optional(), program: z.string().min(1).optional(), line: z.string().min(1).optional(), note: z.string().optional() })
  .strict();

export function timeRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/time/sheets/:period', summary: "A timesheet as text (VAN-3095), the caller's by default: period is a day for the week (Sunday to Saturday) that holds it, or YYYY-MM for a month; person reads another person's, for an org admin", tag: 'time', params: ['period'], query: ['person'], auth: 'user', responses: { '200': '{ address, version, text }', '403': "another person's hours, read by someone who may not" } });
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
  return app;
}
