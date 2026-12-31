/**
 * A session's own report on its run (VAN-3167): its beat, whose turn it is
 * on, its name, when it opened, the commits it made, what it spent, what is left of its order as its turn
 * ends, and its end. The plugin's hooks call these, the same in both
 * editions. A caller names its run in the run header, and its bearer is
 * an agent's token or the key its session registered over its signed-in
 * connection (`Bearer vrk_<key>`); a key speaks on these routes and
 * nowhere else.
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { AGENT_HEADER, beatNews, leftReason } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body } from './common.ts';
import { HttpError } from '../http.ts';
import type { Principal } from '../auth/principal.ts';
import { aiOf } from '../auth/agent-shown.ts';
import { runKeyOf, runKeyPrincipal, tieRunKey } from '../tracking/run-key.ts';
import { beat, COMMITS_MAX, endRun, nameRun, openRun, reportCommits, sendsBack, tellPerson } from '../tracking/liveness.ts';
import { claimMade } from '../tracking/commit-claim.ts';
import { pauseTurn, setTurn } from '../tracking/rest.ts';
import { leftOf } from '../tracking/left.ts';
import { AskBody, AskEndBody, closeAsks, openAsk } from '../tracking/run-asks.ts';
import { conversationOfRun } from '../sprout/answer-back.ts';
import { fileThese } from '../tracking/unfiled.ts';
import { askOnlyHere } from '../tracking/ask-home.ts';
import { reportSpend, SpendSchema } from '../tracking/spend.ts';
import { BeatBody } from './runs.ts';
import { keepPulse, pulseTeller } from '../day/pulse.ts';
import { minuteOf } from '../day/pulse-model.ts';

const TurnBody = z.object({ turn: z.enum(['agent', 'person', 'paused']) }).strict();
const NameBody = z.object({ title: z.string().min(1).max(4000) }).strict();
const Sha = z.string().regex(/^[0-9a-fA-F]{7,40}$/);
const CommitsBody = z.object({ shas: z.array(Sha).min(1).max(COMMITS_MAX), made: z.array(z.object({ sha: Sha, message: z.string().max(20_000), files: z.array(z.string().max(1000)).max(300), repository: z.string().max(300).optional(), workspace: z.string().max(100).optional() }).strict()).max(COMMITS_MAX).optional() }).strict();
const OpenedBody = z.object({ at: z.string().datetime() }).strict();
/** What the stop hook read in the reply the turn ends on: that it keeps the conversation open, and whether a hook sent this turn back already. */
/** The most seconds one batch of the pulse carries, and how far back and ahead of the hub's clock a second may be. */
export const PULSE_SECONDS_MAX = 600;
const PULSE_BACK_MS = 60 * 60_000;
const PULSE_AHEAD_MS = 60_000;
/** Each second a session's agent acted in, as seconds since the epoch, and how many events it made in it (VANW-1378). */
const PulseBody = z.object({ seconds: z.array(z.tuple([z.number().int().positive(), z.number().int().min(1).max(10_000)])).min(1).max(PULSE_SECONDS_MAX) }).strict();
const StopBody = z.object({ keepOpen: z.boolean().optional(), again: z.boolean().optional() }).strict();

type Session = Principal & { readonly run: string };

export function sessionRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  /** The session that calls: an agent's own sign-in that names its run, else the run and its key. */
  const session = async (c: Context<HubEnv>): Promise<Session> => {
    const signed = c.get('principal');
    if (signed && (!signed.agent || !signed.run)) throw new HttpError(403, 'a session route takes an agent that names its run in the run header');
    const p = signed ?? (await runKeyPrincipal(ctx, c.req.raw));
    // A token's report carries the session's key too, so the hub ties the session's connection to this run.
    const key = signed ? runKeyOf(c.req.raw) : undefined;
    if (signed && key) await tieRunKey(ctx, signed, key);
    if (!p?.run) throw new HttpError(401, 'a session route takes the run header, with a token or the run key its session registered as its bearer (Bearer vrk_<key>)');
    return { ...p, run: p.run };
  };
  const who = 'Called with the run header and a bearer: an agent token, or the run key the session registered, as Bearer vrk_<key> (VAN-3167)';
  reg.add({ method: 'post', path: '/session/beat', summary: `A session's beat: its run is alive, with where it sits and where it stands in git; the x-vantage-agent header says which agent it runs. The first beat makes the run. It answers what a bridged run's beat answers, and said, the same news in the words a bridge says to its session. ${who}`, tag: 'floor', auth: 'none', body: { facts: '{ repository, branch, commit, uncommitted }', seat: '{ machine, app, session, thread, dir }' }, responses: { '200': '{ back, taken, heard?, done?, stopped?, resumed?, reread?, said? }', '401': 'no token and no run key the hub keeps' } });
  app.post('/session/beat', async (c) => {
    const p = await session(c);
    const b = await body(c, BeatBody);
    const answer = await beat(ctx, p, b.facts, b.seat, aiOf(c.req.header(AGENT_HEADER)));
    // A session with no bridge hears its news through its hooks: the words a bridge would say, said last so a shell reads them.
    const { resumed, reread, ...rest } = answer;
    const said = beatNews({ ...rest, ...(resumed ? { resumed } : {}), ...(reread ? { reread } : {}) });
    return c.json({ ...answer, ...(said ? { said } : {}) });
  });
  reg.add({ method: 'post', path: '/session/turn', summary: `Whose turn the session is on: agent while it works, person once it waits for them. paused is a turn that ended with work of its own still running: the session stays the agent's, and lets go of each item it waits on, so a wake reaches it. ${who}`, tag: 'floor', auth: 'none', body: { turn: 'agent | person | paused' }, responses: { '200': '{ turn }' } });
  app.post('/session/turn', async (c) => {
    const p = await session(c);
    const { turn } = await body(c, TurnBody);
    return c.json(turn === 'paused' ? await pauseTurn(ctx, p, p.run) : await setTurn(ctx, p, p.run, turn));
  });
  reg.add({ method: 'post', path: '/session/ask', summary: `What the session asks its person in the app it runs in, sent as its asking tool opens (VANW-7789): the question as its tool draws it, the plan it wants approved, or the label of a secret, never the secret. The same question then opens in Vantage for that person alone, until /session/ask-end closes it. A call with only a link adds where the conversation opens to an ask sent before. A conversation Vantage hosts is passed over: its question is drawn already. ${who}`, tag: 'floor', auth: 'none', body: { call: "the tool call's id", kind: 'question | plan | secret', questions: '[{ question, header?, options: [{ label, description? }], multiSelect? }]', plan: 'the plan', label: "the secret's label", link: 'where the conversation opens' }, responses: { '200': '{ kept }' } });
  app.post('/session/ask', async (c) => {
    const p = await session(c);
    const b = await body(c, AskBody);
    if (await conversationOfRun(ctx.db, p.orgId, p.run)) return c.json({ kept: false });
    const kept = await openAsk(ctx.db, p, p.run, b);
    if (kept) await tellPerson(ctx.db, p.userId);
    ctx.log.info('run.ask', { run: p.run, kind: 'kind' in b ? b.kind : 'link', kept });
    return c.json({ kept });
  });
  reg.add({ method: 'post', path: '/session/ask-end', summary: `A question the session asked in its app is closed there, answered or not, so it closes in Vantage too; with no call, every one it has open. ${who}`, tag: 'floor', auth: 'none', body: { call: "the tool call's id" }, responses: { '200': '{ closed }' } });
  app.post('/session/ask-end', async (c) => {
    const p = await session(c);
    const closed = await closeAsks(ctx.db, p.orgId, p.run, (await body(c, AskEndBody)).call);
    if (closed) await tellPerson(ctx.db, p.userId);
    return c.json({ closed });
  });
  reg.add({ method: 'post', path: '/session/name', summary: `Names the session's run by the first prompt its person typed: the first line, cut short. The first name holds, and only the run's person is shown it. ${who}`, tag: 'floor', auth: 'none', body: { title: 'the prompt' }, responses: { '200': '{ title }' } });
  app.post('/session/name', async (c) => {
    const p = await session(c);
    return c.json(await nameRun(ctx, p, p.run, (await body(c, NameBody)).title));
  });
  reg.add({ method: 'post', path: '/session/commits', summary: `The commits the session made, as its checkout's own log tells them (VANW-1426). A commit that names an item nobody holds claims it for this run at once, and for no other run in the same checkout. made tells each whole: of it the hub keeps the items it names and the files that draw a screen, so the session's stop can ask for a picture the item is owed (VAN-3135). ${who}`, tag: 'floor', auth: 'none', body: { shas: `[sha], 7 to 40 hex characters, at most ${COMMITS_MAX}`, made: '[{ sha, message, files, repository?, workspace? }]' }, responses: { '200': '{ kept }' } });
  app.post('/session/commits', async (c) => {
    const p = await session(c);
    const b = await body(c, CommitsBody);
    const kept = await reportCommits(ctx, p, b.shas, b.made);
    await claimMade(ctx, p, b.made ?? []);
    return c.json(kept);
  });
  reg.add({ method: 'post', path: '/session/opened', summary: `When the session opened, as its transcript tells it (VAN-3169): a session resumed in a new process, or one the hub could not hear at first, was open before the hub's first word of it. The run's start moves back to it, never forward. ${who}`, tag: 'floor', auth: 'none', body: { at: 'the instant the session opened' }, responses: { '200': '{ started }', '400': 'an instant after now' } });
  app.post('/session/opened', async (c) => {
    const p = await session(c);
    return c.json(await openRun(ctx, p, p.run, (await body(c, OpenedBody)).at));
  });
  reg.add({ method: 'post', path: '/session/spend', summary: `What the session spent so far, as its run's spend: tokens by kind for each model, the most context a turn read, and how often it changed files in each repository, with the space that repository's pointer names, so the hub knows building from talking and which space pays. Totals only. ${who}`, tag: 'floor', auth: 'none', body: { usage: '[{ model, input, cacheWrite, cacheWrite1h?, cacheRead, output }]', peak: 'tokens', changed: '[{ repository, workspace?, marks }]' }, responses: { '200': '{ kept, usd? }' } });
  app.post('/session/spend', async (c) => {
    const p = await session(c);
    return c.json(await reportSpend(ctx, p, p.run, await body(c, SpendSchema)));
  });
  reg.add({ method: 'post', path: '/session/pulse', summary: `How busy the session's agent was (VANW-1378): each second it made events in, its tool calls, prompts, and replies counted, with nothing of what they said. The hooks send a batch a second at most; a second more than an hour old or ahead of the hub's clock is passed over. Its person's open pages hear it within a second. ${who}`, tag: 'floor', auth: 'none', body: { seconds: `[[seconds since the epoch, events]], at most ${PULSE_SECONDS_MAX}` }, responses: { '200': '{ kept }' } });
  app.post('/session/pulse', async (c) => {
    const p = await session(c);
    const now = Date.now();
    const counts = new Map<number, number>();
    for (const [at, n] of (await body(c, PulseBody)).seconds) {
      const ms = at * 1000;
      if (ms < now - PULSE_BACK_MS || ms > now + PULSE_AHEAD_MS) continue;
      counts.set(minuteOf(ms), (counts.get(minuteOf(ms)) ?? 0) + n);
    }
    await keepPulse(ctx.db, p, { run: p.run }, counts);
    if (counts.size) pulseTeller(ctx).touch(p.userId, counts.keys());
    return c.json({ kept: [...counts.values()].reduce((a, b) => a + b, 0) });
  });
  reg.add({ method: 'post', path: '/session/stop', summary: `The session's turn is ending (VAN-3131). While an open item it started is the run's own, it answers the stop hook's own words, a block with the next pieces, once for each place those pieces stand. So does an item whose screen its commits changed with no picture of it, or that it reported done with a line only a picture or a live check meets still open (VAN-3135). A reply that keeps the conversation open (keepOpen) while the run's person has no open card from it goes back once, to give each step a card; again says a hook sent the turn back already. A commit that owes an item or a feature by its space's rule goes back once too (VAN-3201). Otherwise the turn is its person's and it answers an empty object. ${who}`, tag: 'floor', auth: 'none', body: { keepOpen: 'the reply says to keep the conversation open', again: 'a hook sent this turn back already' }, responses: { '200': '{ decision: block, reason } | {}' } });
  app.post('/session/stop', async (c) => {
    const p = await session(c);
    const b = await body(c, StopBody);
    const left = await leftOf(ctx, p, p.run);
    const reason = leftReason(left);
    if (reason && (await sendsBack(ctx, p, p.run, left.mark))) return c.json({ decision: 'block', reason });
    // No ask lives only in a conversation: a finish that keeps it open while no card holds a step goes back once.
    const homeless = b.keepOpen && !b.again ? await askOnlyHere(ctx, p, p.run) : undefined;
    if (homeless) return c.json({ decision: 'block', reason: homeless });
    // Work it built that no item or feature names yet: asked for once a commit, while its person's reasons are still in front of it (VAN-3201).
    const unfiled = await fileThese(ctx, p, p.run);
    if (unfiled) return c.json({ decision: 'block', reason: unfiled });
    // A turn that ended asks nothing in its app any more.
    await closeAsks(ctx.db, p.orgId, p.run);
    await setTurn(ctx, p, p.run, 'person');
    return c.json({});
  });
  reg.add({ method: 'post', path: '/session/end', summary: `Ends the session's run as it closes: each claim it holds ends as exited. ${who}`, tag: 'floor', auth: 'none', responses: { '200': '{ released }' } });
  app.post('/session/end', async (c) => c.json(await endRun(ctx, await session(c))));
  return app;
}
