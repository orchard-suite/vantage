/**
 * A person's finished turns for their journal job (JNL-5002). Their own
 * agent posts each turn a person started when it ends; the person's
 * journal job reads the waiting ones and settles each, written or passed.
 * Both act as the person, in their own personal workspace.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { journalWorkspace } from '../journal/text.ts';
import { badRequest, forbidden } from '../http.ts';
import { protects, requireWorkspace, requireWorkspaceById } from '../authz.ts';
import { marked, markedRun, marks } from '../areas/mark.ts';
import { z } from 'zod';
import { areaOf } from '../areas/area.ts';
import { receiveTurn, settleTurns, SettleSchema, turnCounts, TurnInSchema, waitingTurns } from '../journal/turns.ts';
import { filesOfTurns } from '../files/changes.ts';
import { turnsSaved, zoneOf } from '../jobs/fire.ts';
import { clockIn } from '../day.ts';

/** What a carry names: the run whose words the caller reads. */
const CarrySchema = z.object({ run: z.string().min(1).max(200) }).strict();

export function journalTurnRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'post', path: '/journal/turns', summary: "Send a finished turn a person started to their journal job: their prompt and the agent's own messages, never tool output. The same turn sent twice is one", tag: 'journal', body: { source: 'laptop, thread, or sprout', conversation: 'the session or thread', machine: 'optional', startedAt: 'ISO time', endedAt: 'ISO time', prompt: 'what the person wrote', messages: "the agent's messages, in order", asked: 'optional: how many questions the agent asked the person in the turn through its question tool', run: 'optional: the run its agent called the hub under, when not the conversation; the turn carries that run\'s restricted mark' }, auth: 'author', responses: { '200': '{ id, kept, jobs }', '403': 'a background run sends no turns' } });
  app.post('/journal/turns', async (c) => {
    const p = principal(c);
    if (p.background || p.run) throw forbidden('a background run sends no turns: only a turn a person started is journaled');
    // A turn keeps the mark of its own conversation's run (`run`, else the conversation), never the calling agent's: it is stored with that run's areas and waits apart, so the mark does not fence it (VAN-2025, VAN-2042).
    const ws = await journalWorkspace(ctx, p, '~', 'author', { carried: true });
    const t = await body(c, TurnInSchema);
    const id = await receiveTurn(ctx.db, p.orgId, p.userId, ws.id, t);
    if (id) ctx.metrics.journalTurns.add(1, { source: t.source, outcome: 'received' });
    const jobs = id ? await turnsSaved(ctx, p.orgId, p.userId) : 0;
    ctx.log.info('journal.turn.received', { source: t.source, kept: !!id, jobs, chars: t.prompt.length + t.messages.reduce((n, m) => n + m.length, 0) });
    return c.json({ id: id ?? null, kept: !!id, jobs });
  });

  reg.add({ method: 'get', path: '/journal/turns', summary: "Your finished turns waiting for your journal, oldest first, each with the day it ended in your time zone; a chat's turn ends with the files it made or changed, as links. A turn whose run read or wrote a restricted area is left out and counted under marked, by area: read those with area, which marks your run so it writes their words only into that area and your own restricted area (VAN-2025)", tag: 'journal', query: ['limit', 'area'], auth: 'viewer', responses: { '200': '{ turns: [{ id, source, conversation, machine, startedAt, endedAt, day, words }], more, marked: [{ area, waiting, read }], writeTo }' } });
  app.get('/journal/turns', async (c) => {
    const p = principal(c);
    await journalWorkspace(ctx, p, '~', 'viewer');
    const limit = Math.min(50, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));
    const zone = await zoneOf(ctx.db, p.userId);
    const named = c.req.query('area')?.trim();
    // Naming the area is a read of it: the one check marks the run (VAN-2025).
    const area = named ? await requireWorkspace(ctx.db, p, named, 'viewer') : undefined;
    if (area && !protects(area)) throw badRequest(`${area.slug} is not a restricted area; leave out area for your open turns`);
    const { turns, more, marked } = await waitingTurns(ctx.db, p.orgId, p.userId, limit, area?.id);
    const files = await filesOfTurns(ctx, p.userId, turns);
    const own = area ? await areaOf(ctx.db, p.orgId, p.userId) : undefined;
    return c.json({
      turns: turns.map((t) => ({ ...t, ...(files.has(t.id) ? { words: `${t.words}\n\n${files.get(t.id)!}` } : {}), startedAt: t.startedAt.toISOString(), endedAt: t.endedAt.toISOString(), day: clockIn(zone, t.endedAt).day })),
      more,
      marked: marked.map((m) => ({ ...m, read: `GET /api/v1/journal/turns?area=${encodeURIComponent(m.area)}` })),
      ...(area ? { writeTo: own && !own.disabled_at ? `${own.slug}/journal` : null } : {}),
    });
  });

  reg.add({ method: 'post', path: '/journal/turns/settle', summary: 'Settle waiting turns once their journal is written, or pass them with why nothing in them is new', tag: 'journal', body: { turns: 'the turn ids', state: 'written or passed', reason: 'why, for a pass' }, auth: 'author', responses: { '200': '{ settled }' } });
  app.post('/journal/turns/settle', async (c) => {
    const p = principal(c);
    // Settling writes no words, so a run the restricted mark fences still settles what it read (VAN-2025).
    await journalWorkspace(ctx, p, '~', 'viewer');
    const s = await body(c, SettleSchema);
    const done = await settleTurns(ctx.db, p.orgId, p.userId, s, p.run ?? null);
    for (const d of done) {
      ctx.metrics.journalTurns.add(1, { source: d.source, outcome: s.state });
      ctx.metrics.journalTurnLag.record(d.lagSeconds, { source: d.source, outcome: s.state });
    }
    ctx.log.info('journal.turns.settled', { state: s.state, settled: done.length, run: p.run ?? null });
    return c.json({ settled: done.length });
  });

  reg.add({ method: 'post', path: '/journal/turns/carry', summary: "Before you read another run's words to journal them (a sweep of a thread that never sent its turns), take on that run's mark: each restricted area it read or wrote that you may open marks your run too, so you write its words only there and in your own restricted area (VAN-2025)", tag: 'journal', body: { run: "the other run's id: a laptop session's id, as a sweep lists its threads" }, auth: 'viewer', responses: { '200': '{ areas: [the slugs that now mark your run], writeTo }' } });
  app.post('/journal/turns/carry', async (c) => {
    const p = principal(c);
    await journalWorkspace(ctx, p, '~', 'viewer');
    const { run } = await body(c, CarrySchema);
    const areas: string[] = [];
    const held = await marked(ctx.db, p.orgId, run);
    // The mark is taken on by the caller's own conversation; one that names none could hold no mark, so it never reads the words as open (VAN-2042).
    if (held.length && marks(p) && !markedRun(p)) throw forbidden(`the run ${run} read or wrote a restricted area, and its mark goes onto the conversation that reads its words, so a call must name its conversation: send its session id as the run (the x-vantage-run header) and call again`);
    // Each area is read through the one check, which marks the caller's run; one the caller may not open is passed over, and never named.
    for (const a of held) {
      const ws = await requireWorkspaceById(ctx.db, p, a.id, 'viewer').catch(() => undefined);
      if (ws) areas.push(ws.slug);
    }
    const own = areas.length ? await areaOf(ctx.db, p.orgId, p.userId) : undefined;
    ctx.log.info('journal.turns.carried', { areas: areas.length });
    return c.json({ areas, writeTo: own && !own.disabled_at ? `${own.slug}/journal` : null });
  });

  reg.add({ method: 'get', path: '/journal/turns/counts', summary: 'How your journal job keeps up: turns received, waiting, written, and passed by source, and how long a turn waits, since a day', tag: 'journal', query: ['since'], auth: 'viewer', responses: { '200': '{ bySource, lagSeconds: { p50, p90 }, oldestWaiting }' } });
  app.get('/journal/turns/counts', async (c) => {
    const p = principal(c);
    await journalWorkspace(ctx, p, '~', 'viewer');
    const raw = c.req.query('since');
    const since = raw && !Number.isNaN(Date.parse(raw)) ? new Date(raw) : new Date(Date.now() - 7 * 86_400_000);
    return c.json(await turnCounts(ctx.db, p.orgId, p.userId, since));
  });

  return app;
}
