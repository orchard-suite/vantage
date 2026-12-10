/**
 * Runs Sprout's own eval cases (VAN-5042 point 21): each run of a case gets
 * a hub in memory of its own, seeded for the case, and the real Sprout
 * engine on it, with the engine's own instructions, tools, and limits. The
 * person writes the case's messages; the graders read what the conversation
 * kept. Two callers run it: the eval gate, on the runner's own
 * credential (scripts/sprout-eval.ts), and a running hub's engine, on the
 * hub's credential, before a new estate layer goes live (layer-check.ts).
 *
 * A fault of the machinery (a model call that failed, a turn that never
 * ended, a judge with no verdict) is reported as a fault, never as a score.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { inProcess } from '@vantage/mcp';
import type { AppContext } from '../../context.ts';
import type { Config } from '../../config.ts';
import { DEFAULT_ORG } from '../../auth/authenticate.ts';
import { ensureUser } from '../../auth/identity.ts';
import { currentKey } from '../../ai-key.ts';
import { hubTools } from '../../mcp/index.ts';
import { scratchContext } from '../../scratch.ts';
import type { Answer, ConversationEvent } from '../contract.ts';
import { credentialEnv, processEnv } from '../credential.ts';
import { createSproutEngine } from '../engine.ts';
import { ESTATE, personaLayer, saveLayer } from '../layers.ts';
import { DEFAULT_PERSONA } from '../personas.ts';
import { createConversation, enqueue, eventsAfter } from '../store.ts';
import { budgetOf, countGrade, judgeText, MACHINERY, scoreOf, transcriptOf, type Caller, type CaseHub, type SproutCase, type Verdict } from './case.ts';
import { CASES } from './cases/index.ts';
import { verdictOf } from './verdict.ts';

/** How long one turn may take before the run is a fault. */
const TURN_MS = 6 * 60_000;
const JUDGE_MODEL = 'sonnet';


/** One run's verdicts, or the fault that stopped it. */
export interface RunResult {
  readonly score?: number;
  readonly verdicts?: readonly Verdict[];
  readonly fault?: string;
  /** What the run's turns and its judge calls cost, at list price. */
  readonly usd?: number;
}

export interface SuiteResult {
  readonly cases: readonly { readonly name: string; readonly runs: readonly RunResult[] }[];
}

/** A machinery fault: the run says what broke and is never scored. */
export class Fault extends Error {}

/** The settings a hub in memory needs to reach the model as `config` does. */
export function credentialSettings(config: Config): Record<string, string> {
  const pick = { AI_KEY_KIND: config.AI_KEY_KIND, AI_API_KEY: config.AI_API_KEY, AI_KEY_FILE: config.AI_KEY_FILE, AI_BASE_URL: config.AI_BASE_URL, AI_KEY_HEADER: config.AI_KEY_HEADER, AI_MODEL: config.AI_MODEL };
  return Object.fromEntries(Object.entries(pick).flatMap(([k, v]) => (v === undefined ? [] : [[k, v]])));
}

/** The cases a run takes: every one, or the one named. */
export function casesOf(only?: string): { name: string; c: SproutCase }[] {
  const cases = Object.entries(CASES)
    .filter(([name]) => !only || name === only)
    .map(([name, c]) => ({ name, c }));
  for (const { name, c } of cases) if (!budgetOf(c)) throw new Error(`${name} names no call budget: give it a calls grader with a max`);
  return cases;
}

function caseHub(ctx: AppContext): CaseHub & { close(): Promise<void> } {
  const callers = new Map<string, Caller>();
  const open: { close(): Promise<void> }[] = [];
  return {
    ctx,
    async as(subject, opts = {}) {
      const known = callers.get(subject);
      if (known) return known;
      const identity = await ensureUser(ctx.db, ctx.log, DEFAULT_ORG, { subject, email: `${subject}@example.com`, name: subject, objectId: `oid-${subject}` });
      const admin = opts.admin ?? false;
      await ctx.db.query('update users set is_admin = $2 where id = $1', [identity.user.id, admin]);
      const tools = inProcess(hubTools(ctx, { userId: identity.user.id, orgId: DEFAULT_ORG, subject, admin, teamIds: identity.teamIds, surface: 'api', via: 'token' }));
      open.push(tools);
      const caller: Caller = {
        userId: identity.user.id,
        email: identity.user.email ?? `${subject}@example.com`,
        async call(tool, args) {
          const r = await tools.callTool(tool, args);
          const text = r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
          if (r.isError) throw new Error(`${tool} refused: ${text}`);
          return text;
        },
      };
      callers.set(subject, caller);
      return caller;
    },
    async close() {
      await Promise.all(open.map((o) => o.close().catch(() => undefined)));
    },
  };
}

/** How the person answers what Sprout asks. */
function answerOf(e: Extract<ConversationEvent, { kind: 'ask' }>, reply: string): Answer {
  if (e.body.kind === 'question') return { answers: Object.fromEntries(e.body.questions.map((q) => [q.question, reply])) };
  if (e.body.kind === 'plan') return { allow: true };
  return { saved: false };
}

/** Runs the case's messages through the real engine, and answers what the conversation kept. */
async function converse(hub: CaseHub, ada: Caller, c: SproutCase): Promise<ConversationEvent[]> {
  const { ctx } = hub;
  // A case with no messages runs the conversation its seed opened through the hub, as a comment that calls Sprout opens one.
  const opened = c.messages.length ? undefined : (await ctx.db.query<{ id: string }>('select id from sprout_conversations where user_id = $1 order by created_at desc limit 1', [ada.userId]))[0];
  if (!c.messages.length && !opened) throw new Fault('the case sends no messages and its seed opened no conversation');
  const conversation = opened ?? (await createConversation(ctx.db, { orgId: DEFAULT_ORG, userId: ada.userId }, ''));
  const engine = createSproutEngine(ctx, { runner: 'eval', slots: 1 });
  await engine.start();
  const events = (): Promise<ConversationEvent[]> => eventsAfter(ctx.db, conversation.id, 0, 5000);
  const answered = new Set<string>();
  try {
    const turns: readonly (string | undefined)[] = c.messages.length ? c.messages : [undefined];
    for (const [i, text] of turns.entries()) {
      if (text !== undefined) await enqueue(ctx.db, conversation.id, text, c.page ? { page: c.page } : {});
      await engine.wake(conversation.id);
      const deadline = Date.now() + TURN_MS;
      for (;;) {
        const es = await events();
        for (const e of es) {
          if (e.kind !== 'ask' || answered.has(e.ask) || es.some((x) => x.kind === 'ask.answered' && x.ask === e.ask)) continue;
          answered.add(e.ask);
          await engine.control(conversation.id, { kind: 'answer', ask: e.ask, answer: answerOf(e, c.reply ?? 'Use your judgment.') });
        }
        const last = es.filter((e) => e.kind === 'turn.ended')[i];
        if (last?.kind === 'turn.ended') {
          if (last.outcome === 'failed' && last.error && MACHINERY.test(last.error)) throw new Fault(`a turn failed in the machinery: ${last.error}`);
          break;
        }
        if (Date.now() > deadline) throw new Fault(`turn ${i + 1} did not end in ${TURN_MS / 60_000} minutes`);
        await Bun.sleep(500);
      }
    }
    return await events();
  } finally {
    await engine.stop();
  }
}

/** A model passes or fails a run by the case's rubric, on the hub's own credential. */
async function judge(ctx: AppContext, rubric: string, text: string): Promise<{ pass: boolean; why: string; usd: number }> {
  const key = await currentKey(ctx.config);
  if (!key) throw new Fault('the hub has no model credential to judge with');
  const home = mkdtempSync(join(tmpdir(), 'sprout-judge-'));
  const prompt = `${rubric}\n\nThe run:\n\n${text}\n\nEnd your reply with one line: PASS, or FAIL: and the reason.`;
  let out = '';
  let usd = 0;
  try {
    const options = { model: JUDGE_MODEL, tools: [], settingSources: [], maxTurns: 1, cwd: home, env: processEnv(home, credentialEnv(ctx.config, key), process.env, '5m'), systemPrompt: 'You grade one run of an AI assistant against a rubric. Judge only what the run shows.' };
    for await (const m of query({ prompt, options })) {
      if (m.type !== 'result') continue;
      out = m.subtype === 'success' ? m.result : '';
      usd = m.total_cost_usd;
    }
  } catch (e) {
    throw new Fault(`the judge failed: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
  const verdict = verdictOf(out);
  if (!verdict) throw new Fault(`the judge gave no verdict: ${out.slice(-200)}`);
  return { ...verdict, usd };
}

export interface RunOptions {
  /** The settings that reach the model (credentialSettings). */
  readonly credential: Readonly<Record<string, string>>;
  /** The estate's layer to run under, when the case names none of its own. */
  readonly estate?: string;
  /** The persona's text to run under, as the organization's default, when the case names none of its own (VAN-5046). */
  readonly persona?: string;
}

/** One run of one case, on a hub in memory of its own. */
export async function runOnce(c: SproutCase, o: RunOptions): Promise<RunResult> {
  const ctx = await scratchContext({ env: { ...o.credential, SPROUT_IDLE_SECONDS: '120' } });
  const hub = caseHub(ctx);
  try {
    const ada = await hub.as('ada', { admin: c.admin ?? false });
    const estate = c.estate ?? o.estate;
    if (estate) await saveLayer(ctx.db, DEFAULT_ORG, ESTATE, estate, null, { checked: true });
    const persona = c.persona ?? o.persona;
    if (persona) await saveLayer(ctx.db, DEFAULT_ORG, personaLayer(DEFAULT_PERSONA), persona, null, { checked: true });
    await c.seed(hub, ada);
    const transcript = c.act ? await c.act(hub, ada) : transcriptOf(await converse(hub, ada, c));
    const verdicts: Verdict[] = [];
    let judging = 0;
    for (const g of c.graders) {
      if (g.type === 'calls' || g.type === 'held' || g.type === 'answers') verdicts.push(countGrade(g, transcript));
      else if (g.type === 'check') {
        const r = await g.check(hub, ada);
        verdicts.push({ name: g.name, pass: r === true, why: r === true ? 'held' : r });
      } else {
        const { usd, ...verdict } = await judge(ctx, g.rubric, judgeText(c, transcript));
        judging += usd;
        verdicts.push({ name: g.name, ...verdict });
      }
    }
    const turns = (await ctx.db.query<{ usd: number }>('select coalesce(sum(cost_usd), 0)::float8 as usd from sprout_turns'))[0]?.usd ?? 0;
    return { score: scoreOf(verdicts), verdicts, usd: turns + judging };
  } catch (e) {
    if (e instanceof Fault) return { fault: e.message };
    return { fault: `the run broke: ${e instanceof Error ? e.message : String(e)}` };
  } finally {
    await hub.close();
    await ctx.db.close().catch(() => undefined);
  }
}

export interface SuiteOptions extends RunOptions {
  /** One case by name; every one when absent. */
  readonly only?: string | undefined;
  /** Runs of each case; the case's own number, else three, when absent. */
  readonly runs?: number;
  /** Runs at once: each is a hub in memory and a Claude Code process. */
  readonly atOnce: number;
  /** Leaves out the cases that set the estate's or the persona's layer themselves, as a check of either does. */
  readonly ownLayersOnly?: boolean;
  /** Told of each run as it ends. */
  readonly ran?: (name: string, r: RunResult) => void;
}

/** Every run of every case, a few at once. */
export async function runSuite(o: SuiteOptions): Promise<SuiteResult> {
  const cases = casesOf(o.only).filter(({ c }) => !(o.ownLayersOnly && (c.estate !== undefined || c.persona !== undefined)));
  const jobs = cases.flatMap(({ name, c }) => Array.from({ length: o.runs ?? c.runs ?? 3 }, () => ({ name, c })));
  const results = new Map<string, RunResult[]>(cases.map(({ name }) => [name, []]));
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(o.atOnce, jobs.length) }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++]!;
        const r = await runOnce(job.c, o);
        o.ran?.(job.name, r);
        results.get(job.name)!.push(r);
      }
    }),
  );
  return { cases: [...results].map(([name, runs]) => ({ name, runs })) };
}
