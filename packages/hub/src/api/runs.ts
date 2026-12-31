/**
 * Runs over HTTP (VAN-3074): the same text the text space answers at
 * `runs/<scope>` and `runs/<run>`, so a module, a person, and an agent
 * read one answer. `w` names a window for a scope, `events` reads a run's
 * events on from a position.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { principal } from './common.ts';
import { runsThing } from '../tracking/runs-text.ts';
import { leftOf } from '../tracking/left.ts';
import { z } from 'zod';
import { body } from './common.ts';
import { beat, endRun, tellPerson } from '../tracking/liveness.ts';
import { setTurn } from '../tracking/rest.ts';
import { listenerBeat, listenerEnd } from '../tracking/wake.ts';
import { REPORTED, reportWake } from '../tracking/wake-outcome.ts';
import { LISTEN_SECONDS, listenerKeyPerson, listenerOn, QUIET_SECONDS, wakeLines } from '../tracking/listener.ts';
import { HttpError } from '../http.ts';
import { resumeRun, steerRun, stopRun } from '../floor/control.ts';
import { STEER_MAX } from '../floor/words.ts';
import { pickUp } from '../floor/pick-up.ts';
import { replyRun } from '../floor/reply.ts';
import { answerRun } from '../floor/run-ask.ts';
import { answersFor, reportAnswer } from '../tracking/run-asks.ts';
import { runOnFloor } from '../floor/agents.ts';
import { reportSpend, SpendSchema, restateSpend, RestateSchema } from '../tracking/spend.ts';
import { JoinBody, joinSessions, piecesOf } from '../tracking/run-parts.ts';
import { badRequest } from '../http.ts';
import { AGENT_HEADER } from '@vantage/mcp';
import { aiOf } from '../auth/agent-shown.ts';
import { nameStanding } from '../tracking/standing-run.ts';

const TurnBody = z.object({ turn: z.enum(['agent', 'person']) }).strict();
const StandBody = z.object({ scope: z.string().trim().min(1).max(200) }).strict();
const SteerBody = z.object({ text: z.string().min(1).max(STEER_MAX) }).strict();
const AnswerBody = z.object({ question: z.string().min(1).max(200), text: z.string().min(1).max(STEER_MAX) }).strict();

/** Where the bridge's session stood in git when it beat (VAN-3080). */
export const BeatBody = z.object({
  facts: z
    .object({ repository: z.string().max(300).optional(), branch: z.string().max(200).optional(), commit: z.string().max(64).optional(), uncommitted: z.number().int().min(0).max(1_000_000).optional() })
    .strict()
    .optional(),
  // Where the session sits (ORC-1021): a listener on that machine resumes it by these.
  seat: z
    .object({ machine: z.string().max(200).optional(), app: z.string().max(40).optional(), session: z.string().max(200).optional(), thread: z.string().max(200).optional(), dir: z.string().max(1000).optional() })
    .strict()
    .optional(),
}).strict();

/** A listener on a person's machine (ORC-1027): the machine, and the apps it resumes sessions in. */
const ListenerBody = z.object({ machine: z.string().min(1).max(200), apps: z.array(z.string().max(40)).max(10).default([]) }).strict();
const OutcomeBody = z.object({ id: z.string().min(1).max(400), outcome: z.enum(REPORTED), reason: z.string().max(300).optional() }).strict();

/** The person a listener speaks for: a token's, or its machine key's. */
async function listenerPerson(ctx: AppContext, c: Context<HubEnv>): Promise<{ readonly orgId: string; readonly userId: string }> {
  const p = c.get('principal') ?? (await listenerKeyPerson(ctx.db, c.req.raw));
  if (!p) throw new HttpError(401, 'a listener takes a token, or the listener key its machine sent over its signed-in connection (Bearer vlk_<key>)');
  return p;
}

export function runRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  reg.add({ method: 'get', path: '/runs/:id', summary: "Agent runs as text (VAN-3074). A scope id or a space slug answers its runs in a window (~ every space the caller may open; estate every space, for Platform admins and org readers, VAN-3081), newest first, a page of twenty, naming the window before and after and the read that goes on; w=day:YYYY-MM-DD or week:YYYY-MM-DD names the window (today by default), with ,before:<instant> to read on and mine, for the caller's own runs alone. A run's id answers the run whole: order, agent, machine, items with size, time taken, release, and proof, items filed, and events with claim renewals folded; events=<position> reads its events on", tag: 'items', params: ['id'], query: ['w', 'events'], auth: 'user', responses: { '200': '{ address, text }' } });
  app.get('/runs/:id', async (c) => {
    const id = c.req.param('id');
    const events = c.req.query('events');
    const part = events !== undefined ? `events@${events}` : c.req.query('w') || undefined;
    return c.json({ address: `runs/${id}${part ? `#${part}` : ''}`, text: await runsThing(ctx, principal(c), id, part) });
  });
  reg.add({ method: 'get', path: '/runs/:id/left', summary: "What is left of a run's order (VAN-3131), for its own person: the open pieces whose turn is the run's (next), those that wait on other pieces of it (after), and those whose turn is a person's or another run's (person), each with why. A parent brings its open parts and an item the open items it waits on, unless they answer to another owner. A run with no order answers empty lists", tag: 'items', params: ['id'], auth: 'user', responses: { '200': '{ handout?, next, after, person, more }' } });
  app.get('/runs/:id/left', async (c) => c.json(await leftOf(ctx, principal(c), c.req.param('id'))));
  reg.add({ method: 'post', path: '/runs/beat', summary: "A bridged run's beat (VAN-3080): the run the run header names is alive, with where its session stands in git; the x-vantage-agent header says which agent it runs. It renews the run's half-spent claims, and when the run was lost it takes back each claim nobody took. Answers the items taken back and those another run took, and what people said and did to the run since its beat before: notes on the items it claims (heard), steps a person finished that an item it claims waits on (done, VAN-3139), stops (stopped), and a resume (resumed)", tag: 'items', auth: 'user', responses: { '200': '{ back, taken, heard?, done?, stopped?, resumed? }' } });
  app.post('/runs/beat', async (c) => {
    const b = await body(c, BeatBody);
    return c.json(await beat(ctx, principal(c), b.facts, b.seat, aiOf(c.req.header(AGENT_HEADER))));
  });
  reg.add({ method: 'post', path: '/runs/:id/turn', summary: "Whose turn one of your own sessions is on (VANW-1354): agent while it works a turn, person once its turn ended and it waits for you. The plugin's hooks send it as each turn starts and ends, so the Agents page tells an agent at work from one waiting on you", tag: 'floor', params: ['id'], auth: 'user', responses: { '200': '{ turn }' } });
  app.post('/runs/:id/turn', async (c) => c.json(await setTurn(ctx, principal(c), c.req.param('id'), (await body(c, TurnBody)).turn)));
  reg.add({ method: 'post', path: '/runs/:id/spend', summary: "What one of your runs spent so far (VAN-3065), in the one shape every runtime sends (ORC-4007): its tokens by kind for each model, and its peak, the most context one of its turns read since its report before. changed says how often it changed files in each repository so far, with the space that repository's pointer names: from it, the items the run held, and its commits, the hub knows building from talking and which space pays. Totals only, never words. The hub prices it at API prices and keeps it when it adds to the report before; an item's activity counts it against the items the run worked", tag: 'floor', params: ['id'], body: { usage: '[{ model, input, cacheWrite, cacheWrite1h?, cacheRead, output }]', peak: 'tokens', changed: '[{ repository, workspace?, marks }]' }, auth: 'user', responses: { '200': '{ kept, usd? }' } });
  app.post('/runs/:id/spend', async (c) => c.json(await reportSpend(ctx, principal(c), c.req.param('id'), await body(c, SpendSchema))));
  reg.add({ method: 'post', path: '/runs/:id/spend/restate', summary: "Puts one of your runs' spend reports in place of the ones it sent, when its runtime finds it counted wrong: each report its tokens so far by kind for each model, at the time it stood. Totals only. The hub prices them again and keeps each that adds to the one before; every read of the run's spend reads them from then on", tag: 'floor', params: ['id'], body: { reports: '[{ at, usage: [{ model, input, cacheWrite, cacheWrite1h?, cacheRead, output }], peak? }]' }, auth: 'user', responses: { '200': '{ restated, reports?, usd? }' } });
  app.post('/runs/:id/spend/restate', async (c) => c.json(await restateSpend(ctx, principal(c), c.req.param('id'), await body(c, RestateSchema))));
  reg.add({ method: 'post', path: '/listeners/beat', summary: "A listener's beat (ORC-1027): the listener the plugin set up on its person's machine is awake. Answers whether it listens (only an admin turns it off, for the hub or for one person, ORC-0076), the seconds to its next beat, and the wakes that hold an item for a session the person started on this machine (ORC-1021), each with the run, its seat, and until when, for the listener to resume in the app it started in. A call that accepts text/plain gets plain lines a shell reads: on|off <seconds>, then wake, its id, app, thread or session, folder, item, and words, split by tabs; an answer a person gave in Vantage to a question open in T3 Code there is a line of the same shape that starts with answer, for a listener that names t3:answers among its apps. Its bearer is a token, or the listener key its machine sent over its signed-in connection, as Bearer vlk_<key>, which opens the listener's routes alone", tag: 'floor', auth: 'none', body: { machine: 'its name', apps: '["t3", "claude", "t3:answers"]' }, responses: { '200': '{ on, every, wakes, answers }, or plain lines', '401': 'no token and no listener key the hub keeps' } });
  app.post('/listeners/beat', async (c) => {
    const p = await listenerPerson(ctx, c);
    const b = await body(c, ListenerBody);
    const on = await listenerOn(ctx, p.orgId, p.userId);
    const who = { orgId: p.orgId, userId: p.userId, machine: b.machine };
    const wakes = on ? await listenerBeat(ctx.db, { ...who, apps: b.apps }) : [];
    const answers = on ? await answersFor(ctx.db, { ...who, apps: b.apps }) : [];
    if (!on && (await listenerEnd(ctx.db, who))) ctx.log.info('listener.quiet', { userId: p.userId, machine: b.machine });
    if (c.req.header('accept')?.includes('text/plain')) return c.text(wakeLines(on, wakes, answers));
    return c.json({ on, every: on ? LISTEN_SECONDS : QUIET_SECONDS, wakes, answers });
  });
  reg.add({ method: 'post', path: '/listeners/wakes', summary: "A listener says what became of a wake it tried (ORC-1027): landed, failed (the next beat tries again), no-session (it names no thread or session), or app-gone (this machine lacks its app), with why. A turn of that session already marked stands. It says the same of an answer it carried: no-session is a question no longer open there, and any other failure opens it to its person again. Its bearer is the beat's", tag: 'floor', auth: 'none', body: { id: "the wake's id, as the beat gave it", outcome: 'landed | failed | no-session | app-gone', reason: 'why, at most 300 characters' }, responses: { '200': '{ kept }', '401': 'no token and no listener key the hub keeps' } });
  app.post('/listeners/wakes', async (c) => {
    const p = await listenerPerson(ctx, c);
    const b = await body(c, OutcomeBody);
    if (!b.id.startsWith('ask:')) return c.json({ kept: await reportWake(ctx.db, p, b.id, b.outcome, b.reason) });
    const kept = await reportAnswer(ctx.db, p, b.id, b.outcome, b.reason);
    if (kept && b.outcome !== 'landed') await tellPerson(ctx.db, p.userId);
    ctx.log.info('run.answered', { id: b.id, outcome: b.outcome, kept });
    return c.json({ kept });
  });
  reg.add({ method: 'get', path: '/past-sessions', summary: "The caller's own runs that no session reported (VAN-3167), with their events in a window, oldest first: a run the hub named for a connection (whole: one session's), and the run that holds the calls that named no run of each agent that signed in from the caller's own machine. The machine that ran the sessions places each event against its transcripts, then joins them with the POST. A transcript names an item by the key it had then: was is the key an event's item held as the event was written, when it took another number since, and held gives each other key that still finds an item, by the key it holds now. A page of five thousand events; next names the position to read on from", tag: 'floor', query: ['from', 'to', 'after'], auth: 'user', responses: { '200': '{ parts: [{ id, whole }], events: [{ part, position, at, key, was?, type, surface }], held?: { <key>: [<key it held>] }, next? }' } });
  app.get('/past-sessions', async (c) => {
    const [from, to] = [new Date(c.req.query('from') ?? ''), new Date(c.req.query('to') ?? '')];
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw badRequest('from and to are instants, from before to: ?from=2026-01-05T00:00:00Z&to=2026-01-06T00:00:00Z');
    const after = c.req.query('after');
    return c.json(await piecesOf(ctx, principal(c), from, to, after && /^\d+$/.test(after) ? Number(after) : 0));
  });
  reg.add({ method: 'post', path: '/past-sessions', summary: "Joins the caller's past sessions from their pieces (VAN-3167): each session as its machine's transcript tells it (its id as the run, the first line its person asked, when it started and ended, where it sat), and the runs that were pieces of it, whole or as stretches of position. The hub makes a run for a session it lacks, and every read of a piece's events then finds them under the session. A person joins only their own runs, and a machine only the unnamed calls of its own agents; a piece's own address opens its session. Sending a join again changes nothing, and a stretch is joined around the events another session already holds", tag: 'floor', body: { sessions: '[{ run, title?, started, ended, seat?: { machine, app, dir }, pieces: [{ part, first?, last? }] }], up to two hundred' }, auth: 'user', responses: { '200': '{ sessions: [{ run, made, pieces, events, refused }] }' } });
  app.post('/past-sessions', async (c) => c.json(await joinSessions(ctx, principal(c), (await body(c, JoinBody)).sessions)));
  reg.add({ method: 'post', path: '/runs/stand', summary: "The conversation the run header names stands for a program now (ORC-1025): the one standing conversation on its person's own machine that work they start in a browser wakes. It names itself on its person's word; naming another replaces it. Only a run that sits on the person's machine may", tag: 'floor', body: { scope: 'the program, by its scope id' }, auth: 'user', responses: { '200': '{ line }' } });
  app.post('/runs/stand', async (c) => c.json({ line: await nameStanding(ctx.db, principal(c), (await body(c, StandBody)).scope) }));
  reg.add({ method: 'post', path: '/runs/end', summary: "Ends the run the run header names, as its session closes (VAN-3080): each claim it holds ends as exited, and the people its items name hear of work left open", tag: 'items', auth: 'user', responses: { '200': '{ released }' } });
  app.post('/runs/end', async (c) => c.json(await endRun(ctx, principal(c))));
  // A person's acts on a run from the Floor (VAN-5017): each is the hub's own write on the run's items, and the run hears it on its next beat.
  reg.add({ method: 'post', path: '/runs/:run/stop', summary: "Stop an agent's run: every claim it holds ends as stopped, and its next change to those items is refused. The run's person stops it; anyone else must write the item", tag: 'floor', params: ['run'], auth: 'user', responses: { '200': '{ stopped }' } });
  app.post('/runs/:run/stop', async (c) => c.json(await stopRun(ctx, principal(c), c.req.param('run'))));
  reg.add({ method: 'post', path: '/runs/:run/resume', summary: 'Resume a run a person stopped, while it still beats: it may claim those items again, and hears so on its next beat', tag: 'floor', params: ['run'], auth: 'user', responses: { '200': '{ items }' } });
  app.post('/runs/:run/resume', async (c) => c.json(await resumeRun(ctx, principal(c), c.req.param('run'))));
  reg.add({ method: 'post', path: '/runs/:run/pick-up', summary: "Send a stopped run's own conversation back to the work it left (VANW-2152): the listener on its machine reopens that conversation, which hears each item it left unfinished and goes on. Only the run's person sends it, and only while a listener runs on its machine", tag: 'floor', params: ['run'], auth: 'user', responses: { '200': '{ items, machine }', '400': 'it left no work, or nothing can reopen its conversation' } });
  app.post('/runs/:run/pick-up', async (c) => {
    const p = principal(c);
    const id = c.req.param('run');
    const f = await runOnFloor(ctx, p, id);
    if (!f) throw new HttpError(404, `no agent run ${id}`);
    return c.json(await pickUp(ctx, p, f));
  });
  reg.add({ method: 'post', path: '/runs/:run/reply', summary: "Write to an agent that stopped before it finished and asked nothing: its own conversation reopens on its machine, or in Sprout, with the words, and goes on. Only the person it acted for writes to it", tag: 'floor', params: ['run'], body: { text: 'what the agent does next' }, auth: 'user', responses: { '200': '{ said, machine? }' } });
  app.post('/runs/:run/reply', async (c) => {
    const p = principal(c);
    const id = c.req.param('run');
    const { text } = await body(c, SteerBody);
    const f = await runOnFloor(ctx, p, id);
    if (!f) throw new HttpError(404, `no agent run ${id}`);
    return c.json(await replyRun(ctx, p, f, text));
  });
  reg.add({ method: 'post', path: '/runs/:run/answer', summary: "Answer the question your agent has open in T3 Code on your computer (VANW-7789): the listener there answers that same question with the words, and it closes in both places. Only the run's own person answers, one question at a time; a card of several questions, a plan, and a secret are answered in the app", tag: 'floor', params: ['run'], body: { question: 'the id of the ask, as its page names it', text: 'the choice by its label, or your own words' }, auth: 'user', responses: { '200': '{ said, machine? }', '409': 'the question is closed, or an answer is on its way' } });
  app.post('/runs/:run/answer', async (c) => {
    const b = await body(c, AnswerBody);
    return c.json(await answerRun(ctx, principal(c), c.req.param('run'), b.question, b.text));
  });
  reg.add({ method: 'post', path: '/runs/:run/steer', summary: 'Steer a run with a line: a note on the item it works now, which it hears on its next beat', tag: 'floor', params: ['run'], body: { text: 'what the run should know' }, auth: 'user', responses: { '200': '{ status, line, key }' } });
  app.post('/runs/:run/steer', async (c) => c.json(await steerRun(ctx, principal(c), c.req.param('run'), (await body(c, SteerBody)).text)));
  return app;
}
