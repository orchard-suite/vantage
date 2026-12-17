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
import { forbidden } from '../http.ts';
import { receiveTurn, settleTurns, SettleSchema, turnCounts, TurnInSchema, waitingTurns } from '../journal/turns.ts';
import { turnsSaved, zoneOf } from '../jobs/fire.ts';
import { clockIn } from '../day.ts';

export function journalTurnRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'post', path: '/journal/turns', summary: "Send a finished turn a person started to their journal job: their prompt and the agent's own messages, never tool output. The same turn sent twice is one", tag: 'journal', body: { source: 'laptop, thread, or sprout', conversation: 'the session or thread', machine: 'optional', startedAt: 'ISO time', endedAt: 'ISO time', prompt: 'what the person wrote', messages: "the agent's messages, in order", asked: 'optional: how many questions the agent asked the person in the turn through its question tool' }, auth: 'author', responses: { '200': '{ id, kept, jobs }', '403': 'a background run sends no turns' } });
  app.post('/journal/turns', async (c) => {
    const p = principal(c);
    if (p.background || p.run) throw forbidden('a background run sends no turns: only a turn a person started is journaled');
    const ws = await journalWorkspace(ctx, p, '~', 'author');
    const t = await body(c, TurnInSchema);
    const id = await receiveTurn(ctx.db, p.orgId, p.userId, ws.id, t);
    if (id) ctx.metrics.journalTurns.add(1, { source: t.source, outcome: 'received' });
    const jobs = id ? await turnsSaved(ctx, p.orgId, p.userId) : 0;
    ctx.log.info('journal.turn.received', { source: t.source, kept: !!id, jobs, chars: t.prompt.length + t.messages.reduce((n, m) => n + m.length, 0) });
    return c.json({ id: id ?? null, kept: !!id, jobs });
  });

  reg.add({ method: 'get', path: '/journal/turns', summary: "Your finished turns waiting for your journal, oldest first, each with the day it ended in your time zone", tag: 'journal', query: ['limit'], auth: 'viewer', responses: { '200': '{ turns: [{ id, source, conversation, machine, startedAt, endedAt, day, words }], more }' } });
  app.get('/journal/turns', async (c) => {
    const p = principal(c);
    await journalWorkspace(ctx, p, '~', 'viewer');
    const limit = Math.min(50, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));
    const zone = await zoneOf(ctx.db, p.userId);
    const { turns, more } = await waitingTurns(ctx.db, p.orgId, p.userId, limit);
    return c.json({ turns: turns.map((t) => ({ ...t, startedAt: t.startedAt.toISOString(), endedAt: t.endedAt.toISOString(), day: clockIn(zone, t.endedAt).day })), more });
  });

  reg.add({ method: 'post', path: '/journal/turns/settle', summary: 'Settle waiting turns once their journal is written, or pass them with why nothing in them is new', tag: 'journal', body: { turns: 'the turn ids', state: 'written or passed', reason: 'why, for a pass' }, auth: 'author', responses: { '200': '{ settled }' } });
  app.post('/journal/turns/settle', async (c) => {
    const p = principal(c);
    await journalWorkspace(ctx, p, '~', 'author');
    const s = await body(c, SettleSchema);
    const done = await settleTurns(ctx.db, p.orgId, p.userId, s, p.run ?? null);
    for (const d of done) {
      ctx.metrics.journalTurns.add(1, { source: d.source, outcome: s.state });
      ctx.metrics.journalTurnLag.record(d.lagSeconds, { source: d.source, outcome: s.state });
    }
    ctx.log.info('journal.turns.settled', { state: s.state, settled: done.length, run: p.run ?? null });
    return c.json({ settled: done.length });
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
