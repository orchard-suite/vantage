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
import { dayNotes, handChanges, keepNotes, NotesSchema } from '../journal/notes.ts';
import { requireDay } from '../journal/day.ts';
import { journalSproutAgain } from '../sprout/journal-turn.ts';
import { turnsSaved, zoneOf } from '../jobs/fire.ts';
import { clockIn } from '../day.ts';

/** The days whose turns are sent again. */
const AgainSchema = z.object({ from: z.string(), to: z.string() }).strict();
/** What a carry names: the run whose words the caller reads. */
const CarrySchema = z.object({ run: z.string().min(1).max(200) }).strict();

export function journalTurnRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'post', path: '/journal/turns', summary: "Send a finished turn a person started to their journal job: their prompt, their answers on question cards, and the agent's own messages, never tool output. The same turn sent twice is one", tag: 'journal', body: { source: 'laptop, thread, or sprout', conversation: 'the session or thread', machine: 'optional', startedAt: 'ISO time', endedAt: 'ISO time', prompt: 'what the person wrote', messages: "in order: each of the agent's messages as text, and each answer the person gave on a question card as { person }", open: "optional: the agent still had work of its own running, so the turn goes on and is sent again", again: 'optional: sent again on purpose, so its day is written again', asked: 'optional: how many questions the agent asked the person in the turn through its question tool', run: 'optional: the run its agent called the hub under, when not the conversation; the turn carries that run\'s restricted mark' }, auth: 'author', responses: { '200': '{ id, kept, jobs }', '403': 'a background run sends no turns' } });
  app.post('/journal/turns', async (c) => {
    const p = principal(c);
    if (p.background || p.run) throw forbidden('a background run sends no turns: only a turn a person started is journaled');
    // A turn keeps the mark of its own conversation's run (`run`, else the conversation), never the calling agent's: it is stored with that run's areas and waits apart, so the mark does not fence it (VAN-2025, VAN-2042).
    const ws = await journalWorkspace(ctx, p, '~', 'author', { carried: true });
    const t = await body(c, TurnInSchema);
    const id = await receiveTurn(ctx.db, p.orgId, p.userId, ws.id, t);
    if (id) ctx.metrics.journalTurns.add(1, { source: t.source, outcome: 'received' });
    const jobs = id && !t.again ? await turnsSaved(ctx, p.orgId, p.userId) : 0;
    ctx.log.info('journal.turn.received', { source: t.source, kept: !!id, jobs, open: t.open === true, chars: t.prompt.length + t.messages.reduce((n, m) => n + (typeof m === 'string' ? m : m.person).length, 0) });
    return c.json({ id: id ?? null, kept: !!id, jobs });
  });

  reg.add({ method: 'get', path: '/journal/turns', summary: "Your finished turns waiting for your journal, oldest first, each with the day it ended in your time zone; a chat's turn ends with the files it made or changed, as links. A turn whose run read or wrote a restricted area is left out and counted under marked, by area: read those with area, which marks your run so it writes their words only into that area and your own restricted area (VAN-2025). With day, only the turns that ended on it, those sent again too, which no other read hands out", tag: 'journal', query: ['limit', 'area', 'day'], auth: 'viewer', responses: { '200': '{ turns: [{ id, source, conversation, machine, startedAt, endedAt, day, open, words }], more, marked: [{ area, waiting, read }], writeTo }' } });
  app.get('/journal/turns', async (c) => {
    const p = principal(c);
    await journalWorkspace(ctx, p, '~', 'viewer');
    const limit = Math.min(50, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));
    const zone = await zoneOf(ctx.db, p.userId);
    const named = c.req.query('area')?.trim();
    const day = c.req.query('day')?.trim();
    // Naming the area is a read of it: the one check marks the run (VAN-2025).
    const area = named ? await requireWorkspace(ctx.db, p, named, 'viewer') : undefined;
    if (area && !protects(area)) throw badRequest(`${area.slug} is not a restricted area; leave out area for your open turns`);
    const { turns, more, marked } = await waitingTurns(ctx.db, p.orgId, p.userId, limit, area?.id, day ? { day: requireDay(day), zone } : undefined);
    const files = await filesOfTurns(ctx, p.userId, turns);
    const own = area ? await areaOf(ctx.db, p.orgId, p.userId) : undefined;
    return c.json({
      turns: turns.map((t) => ({ ...t, ...(files.has(t.id) ? { words: `${t.words}\n\n${files.get(t.id)!}` } : {}), startedAt: t.startedAt.toISOString(), endedAt: t.endedAt.toISOString(), day: clockIn(zone, t.endedAt).day })),
      more,
      marked: marked.map((m) => ({ ...m, read: `GET /api/v1/journal/turns?area=${encodeURIComponent(m.area)}${day ? `&day=${day}` : ''}` })),
      ...(area ? { writeTo: own && !own.disabled_at ? `${own.slug}/journal` : null } : {}),
    });
  });

  reg.add({ method: 'post', path: '/journal/turns/again', summary: "Send your Sprout chats' turns of some days to your journal job again, so those days can be written again from the words themselves: from and to are days, both kept, at most 31 apart. They wait for a run by hand of the job whose ask names the day. A laptop sends its own again with journal resend", tag: 'journal', body: { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' }, auth: 'author', responses: { '200': '{ sent }' } });
  app.post('/journal/turns/again', async (c) => {
    const p = principal(c);
    await journalWorkspace(ctx, p, '~', 'author');
    const { from, to } = await body(c, AgainSchema);
    const [start, end] = [new Date(`${requireDay(from)}T00:00:00Z`), new Date(Date.parse(`${requireDay(to)}T00:00:00Z`) + 2 * 86_400_000)];
    if (end <= start || end.getTime() - start.getTime() > 33 * 86_400_000) throw badRequest('to is a day on or after from, at most 31 days later');
    const zone = await zoneOf(ctx.db, p.userId);
    const sent = await journalSproutAgain(ctx, p.orgId, p.userId, start, end, (at) => {
      const day = clockIn(zone, at).day;
      return day >= from && day <= to;
    });
    ctx.log.info('journal.turns.again', { from, to, sent });
    return c.json({ sent });
  });

  reg.add({ method: 'get', path: '/journal/notes', summary: "A day's notes, the facts its story is written from, each with its subject and who did it; and byHand, what a person changed on the page themselves, which the story keeps", tag: 'journal', query: ['day', 'journal'], auth: 'viewer', responses: { '200': '{ day, notes: [{ id, subject, who, text, turn, at }], byHand: [{ at, added, removed }] }' } });
  app.get('/journal/notes', async (c) => {
    const ws = await journalWorkspace(ctx, principal(c), c.req.query('journal')?.trim() || '~', 'viewer');
    const day = requireDay(c.req.query('day') ?? '');
    const [notes, byHand] = await Promise.all([dayNotes(ctx.db, ws.id, day), handChanges(ctx, ws, day)]);
    return c.json({ day, notes, byHand });
  });

  reg.add({ method: 'post', path: '/journal/notes', summary: "Keep a day's notes before you write its story: one fact each, with the subject it belongs to, who did it (me, agent, or other), and the turn it came from. A turn named again loses the notes it left on that day before, so a turn that went on is noted afresh", tag: 'journal', body: { day: 'YYYY-MM-DD', notes: '[{ subject, who, text, turn?, at? }]', rename: 'subjects whose heading changed, { old: new }', turns: 'turns whose notes go, with none in their place', journal: 'the restricted journal a read named as writeTo' }, auth: 'author', responses: { '200': '{ kept, replaced, notes }' } });
  app.post('/journal/notes', async (c) => {
    const p = principal(c);
    const n = await body(c, NotesSchema);
    const ws = await journalWorkspace(ctx, p, n.journal?.replace(/\/journal$/, '') ?? '~', 'author');
    const done = await keepNotes(ctx, p, ws, n);
    ctx.log.info('journal.notes.kept', { workspaceId: ws.id, day: n.day, ...done });
    return c.json(done);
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
