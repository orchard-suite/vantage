/**
 * A workspace's journal over HTTP (VAN-3083): its days in a range, one
 * day with its revision, its versions, a write against the revision read,
 * and a rollback, which is itself a new version. The Journal tab writes
 * through these, under the same checks as the text space.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { journalWorkspace, rangeOf } from '../journal/text.ts';
import { movePassage } from '../journal/passage.ts';
import { strikeDay } from '../journal/strike.ts';
import { passageAct } from '../desk/acts.ts';
import { dayText, dayVersion, dayVersions, journalDays, requireDay, rollbackDay, writeDay, type DayState, type DayVersion, type DayWritten } from '../journal/store.ts';

const Revision = z.string().regex(/^[0-9a-f]{12}$/, 'the 12 hex digits of the revision you read');

const versionJson = (v: DayVersion): Record<string, unknown> => ({ id: v.id, at: v.createdAt.toISOString(), author: v.author, agent: v.agent, surface: v.surface, size: v.size, revision: v.revision, message: v.message, rollbackOf: v.rollbackOf });
const stateJson = (s: DayState): Record<string, unknown> => ({ day: s.day, text: s.text, revision: s.revision, version: s.head ? versionJson(s.head) : null });
const writtenJson = (w: DayWritten): [Record<string, unknown>, 200 | 409] => [{ status: w.status, ...stateJson(w.state) }, w.status === 'moved' ? 409 : 200];

export function journalRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const day = (raw: string | undefined): string => requireDay(raw ?? '');

  reg.add({ method: 'get', path: '/workspaces/:workspace/journal', summary: "The days a space's journal has a page for, newest first, inside a range of days", tag: 'journal', params: ['workspace'], query: ['from', 'to', 'limit'], auth: 'viewer', responses: { '200': '{ days: [{ day, size, revision, updatedAt }] }', '404': 'the space keeps no journal' } });
  app.get('/workspaces/:workspace/journal', async (c) => {
    const ws = await journalWorkspace(ctx, principal(c), c.req.param('workspace'), 'viewer');
    const from = c.req.query('from');
    const to = c.req.query('to');
    const range = rangeOf(from || to ? `${from ?? ''}..${to ?? ''}` : undefined);
    const limit = Math.min(1000, Math.max(1, Number(c.req.query('limit') ?? 400) || 400));
    return c.json({ days: (await journalDays(ctx, ws.id, range, limit)).map((d) => ({ ...d, updatedAt: d.updatedAt.toISOString() })) });
  });

  reg.add({ method: 'get', path: '/workspaces/:workspace/journal/:day', summary: 'One journal day: its text and revision; a day with no page is empty', tag: 'journal', params: ['workspace', 'day'], auth: 'viewer', responses: { '200': '{ day, text, revision, version }' } });
  app.get('/workspaces/:workspace/journal/:day', async (c) => {
    const ws = await journalWorkspace(ctx, principal(c), c.req.param('workspace'), 'viewer');
    return c.json(stateJson(await dayText(ctx, ws, day(c.req.param('day')))));
  });

  reg.add({ method: 'get', path: '/workspaces/:workspace/journal/:day/versions', summary: "A journal day's versions, newest first: who wrote each, through which agent, and when; with ?version, that version's text", tag: 'journal', params: ['workspace', 'day'], query: ['version'], auth: 'viewer' });
  app.get('/workspaces/:workspace/journal/:day/versions', async (c) => {
    const ws = await journalWorkspace(ctx, principal(c), c.req.param('workspace'), 'viewer');
    const d = day(c.req.param('day'));
    const one = c.req.query('version');
    if (one) {
      const v = await dayVersion(ctx, ws, d, one);
      return c.json({ ...versionJson(v.version), text: v.text });
    }
    return c.json({ versions: (await dayVersions(ctx, ws.id, d)).map(versionJson) });
  });

  reg.add({ method: 'put', path: '/workspaces/:workspace/journal/:day', summary: "Write a journal day's whole text against the revision you read; a day that moved since saves nothing and answers as it stands. Up to 256 KB", tag: 'journal', params: ['workspace', 'day'], body: { text: 'the whole page', revision: 'the revision you read; leave out for a day with no page' }, auth: 'author', responses: { '200': '{ status: saved|unchanged, day, text, revision, version }', '409': '{ status: moved, ... the day as it stands }', '400': 'larger than 256 KB, or a write with no revision to a day that has a page' } });
  app.put('/workspaces/:workspace/journal/:day', async (c) => {
    const p = principal(c);
    const ws = await journalWorkspace(ctx, p, c.req.param('workspace'), 'author');
    const input = await body(c, z.object({ text: z.string(), revision: Revision.optional(), message: z.string().max(500).optional() }));
    const [json, status] = writtenJson(await writeDay(ctx, p, ws, day(c.req.param('day')), input.text, { revision: input.revision, surface: p.surface, message: input.message }));
    return c.json(json, status);
  });

  reg.add({ method: 'post', path: '/workspaces/:workspace/journal/:day/rollback', summary: 'Roll a journal day back to one of its versions; the rollback is itself a new version, so nothing is lost', tag: 'journal', params: ['workspace', 'day'], body: { version: 'the version to put back', revision: 'the revision you read' }, auth: 'author', responses: { '200': '{ status: saved|unchanged, ... }', '409': '{ status: moved, ... the day as it stands }' } });
  app.post('/workspaces/:workspace/journal/:day/rollback', async (c) => {
    const p = principal(c);
    const ws = await journalWorkspace(ctx, p, c.req.param('workspace'), 'author');
    const input = await body(c, z.object({ version: z.string().min(1).max(64), revision: Revision }));
    const [json, status] = writtenJson(await rollbackDay(ctx, p, ws, day(c.req.param('day')), input.version, { revision: input.revision, surface: p.surface }));
    return c.json(json, status);
  });

  reg.add({ method: 'post', path: '/workspaces/:workspace/journal/:day/strike', summary: "Strike passages from every saved version of a journal day once the day no longer holds them; each reads [struck]. The audit log keeps the strike, never the words", tag: 'journal', params: ['workspace', 'day'], body: { text: 'the passages, each exactly as an old version reads' }, auth: 'author', responses: { '200': '{ address, found, versions }', '400': 'the day still holds a passage, or no version does' } });
  app.post('/workspaces/:workspace/journal/:day/strike', async (c) => {
    const input = await body(c, z.object({ text: z.array(z.string()).min(1).max(20) }));
    return c.json(await strikeDay(ctx, principal(c), c.req.param('workspace'), day(c.req.param('day')), input.text));
  });

  reg.add({ method: 'post', path: '/workspaces/:workspace/journal/:day/move', summary: 'Move one passage of a journal day into the same day of another space of its person, in one act; the passage must read exactly as sent and be on the day once', tag: 'journal', params: ['workspace', 'day'], body: { passage: 'the passage, exactly as it reads on the day', to: "optional: the slug of the space it goes to; default the restricted area of the day's space" }, auth: 'author', responses: { '200': '{ moved: the characters moved, to }', '400': 'the passage is not on the day, or is there more than once', '403': 'the space named does not take it', '409': 'the day changed while the passage moved' } });
  app.post('/workspaces/:workspace/journal/:day/move', async (c) => {
    const p = principal(c);
    const input = await body(c, z.object({ passage: z.string().min(1).max(100_000), to: z.string().min(1).max(200).optional() }));
    const moved = await movePassage(ctx, p, c.req.param('workspace'), day(c.req.param('day')), input.passage, input.to);
    await passageAct(ctx, p, moved.area, moved.back);
    return c.json({ moved: input.passage.length, to: moved.area.slug });
  });

  return app;
}
