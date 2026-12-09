/**
 * Runs Sprout's own eval cases (VAN-5042 point 21): each run of a case
 * gets a fresh in-process hub, seeded for the case, and the real Sprout
 * engine on it, with the engine's own instructions, tools, and limits. The
 * person writes the case's messages; the graders read what the
 * conversation kept. The model is reached with the lander's own Claude
 * credential, passed the way a hub on a subscription takes it, so no hub
 * secret is needed. The eval gate runs this for the `evals-hub/sprout`
 * suite and judges its scores as it judges every case (VAN-5014).
 *
 *   bun scripts/sprout-eval.ts --json <out> [--case <name>] [--runs <n>]
 *
 * A fault of the machinery (no credential, a model call that failed, a
 * turn that never ended, a judge with no verdict) is reported as a fault,
 * never as a score.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { hubTools } from '../packages/hub/src/mcp/index.ts';
import { inProcess } from '../packages/mcp/src/index.ts';
import { testApp, testUser, type TestApp } from '../packages/hub/src/testing.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { createSproutEngine } from '../packages/hub/src/sprout/engine.ts';
import { createConversation, enqueue, eventsAfter } from '../packages/hub/src/sprout/store.ts';
import type { Answer, ConversationEvent } from '../packages/hub/src/sprout/contract.ts';
import { budgetOf, countGrade, judgeText, scoreOf, transcriptOf, type Caller, type CaseHub, type SproutCase, type Verdict } from './sprout-eval/case.ts';
import { MACHINERY } from './eval-gate.ts';

/** Where Sprout's cases live. */
export const SPROUT_DIR = join(import.meta.dir, '..', 'evals-hub', 'sprout');
/** How long one turn may take before the run is a fault. */
const TURN_MS = 6 * 60_000;
/** Runs at once: each is a hub and a Claude Code process. */
const AT_ONCE = 4;
const JUDGE_MODEL = 'sonnet';

/** One run's verdicts, or the fault that stopped it. */
export interface RunResult {
  readonly score?: number;
  readonly verdicts?: readonly Verdict[];
  readonly fault?: string;
}

export interface SuiteResult {
  readonly cases: readonly { readonly name: string; readonly runs: readonly RunResult[] }[];
}

/** A machinery fault: the run says what broke and is never scored. */
class Fault extends Error {}

/** The lander's own Claude credential, as a hub's settings name it. */
export function landerCredential(env: Readonly<Record<string, string | undefined>>, settingsFile = join(homedir(), '.claude', 'settings.json')): Record<string, string> {
  let settings: Record<string, string | undefined> = {};
  try {
    settings = (JSON.parse(readFileSync(settingsFile, 'utf8')) as { env?: Record<string, string> }).env ?? {};
  } catch {
    // No settings file: the environment alone decides.
  }
  const token = env['CLAUDE_CODE_OAUTH_TOKEN'] ?? settings['CLAUDE_CODE_OAUTH_TOKEN'];
  if (token) return { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: token };
  const key = env['ANTHROPIC_API_KEY'] ?? settings['ANTHROPIC_API_KEY'];
  if (key) return { AI_KEY_KIND: 'key', AI_API_KEY: key, AI_BASE_URL: 'https://api.anthropic.com/v1', AI_KEY_HEADER: 'x-api-key' };
  throw new Fault('the lander has no Claude credential: set CLAUDE_CODE_OAUTH_TOKEN (claude setup-token) or ANTHROPIC_API_KEY');
}

/** The cases, by folder name. */
export async function loadCases(only?: string): Promise<{ name: string; c: SproutCase }[]> {
  if (!existsSync(SPROUT_DIR)) return [];
  const names = readdirSync(SPROUT_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(SPROUT_DIR, d.name, 'case.ts')))
    .map((d) => d.name)
    .filter((n) => !only || n === only)
    .sort();
  return Promise.all(names.map(async (name) => ({ name, c: ((await import(join(SPROUT_DIR, name, 'case.ts'))) as { default: SproutCase }).default })));
}

function caseHub(t: TestApp): CaseHub {
  const callers = new Map<string, Caller>();
  return {
    t,
    async as(subject, opts = {}) {
      const known = callers.get(subject);
      if (known) return known;
      const { principal, identity } = await testUser(t.ctx, subject, { admin: opts.admin ?? false });
      const tools = inProcess(hubTools(t.ctx, principal));
      const caller: Caller = {
        userId: principal.userId,
        email: identity.user.email ?? `${subject}@example.com`,
        async call(tool, args) {
          const r = await tools.callTool(tool, args);
          const text = r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
          if (r.isError) throw new Error(`${tool} refused the seed: ${text}`);
          return text;
        },
      };
      callers.set(subject, caller);
      return caller;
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
  const { ctx } = hub.t;
  const conversation = await createConversation(ctx.db, { orgId: DEFAULT_ORG, userId: ada.userId }, '');
  const engine = createSproutEngine(ctx, { runner: 'eval', slots: 1 });
  await engine.start();
  const events = (): Promise<ConversationEvent[]> => eventsAfter(ctx.db, conversation.id, 0, 5000);
  const answered = new Set<string>();
  try {
    for (const [i, text] of c.messages.entries()) {
      await enqueue(ctx.db, conversation.id, text, c.page ? { page: c.page } : {});
      await engine.wake(conversation.id);
      const deadline = Date.now() + TURN_MS;
      for (;;) {
        const es = await events();
        for (const e of es) {
          if (e.kind !== 'ask' || answered.has(e.ask) || es.some((x) => x.kind === 'ask.answered' && x.ask === e.ask)) continue;
          answered.add(e.ask);
          await engine.control(conversation.id, { kind: 'answer', ask: e.ask, answer: answerOf(e, c.reply ?? 'Use your judgment.') });
        }
        const ends = es.filter((e) => e.kind === 'turn.ended');
        const last = ends[i];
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

/** A model passes or fails a run by the case's rubric. */
async function judge(rubric: string, text: string, credential: Record<string, string>): Promise<{ pass: boolean; why: string }> {
  const home = mkdtempSync(join(tmpdir(), 'sprout-judge-'));
  const env: Record<string, string> = { PATH: process.env['PATH'] ?? '/usr/bin:/bin', HOME: home, CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };
  if (credential['AI_KEY_KIND'] === 'claude-subscription') env['CLAUDE_CODE_OAUTH_TOKEN'] = credential['AI_API_KEY']!;
  else env['ANTHROPIC_API_KEY'] = credential['AI_API_KEY']!;
  const prompt = `${rubric}\n\nThe run:\n\n${text}\n\nEnd your reply with one line: PASS, or FAIL: and the reason.`;
  let out = '';
  try {
    for await (const m of query({ prompt, options: { model: JUDGE_MODEL, tools: [], settingSources: [], maxTurns: 1, cwd: home, env, systemPrompt: 'You grade one run of an AI assistant against a rubric. Judge only what the run shows.' } })) {
      if (m.type === 'result') out = m.subtype === 'success' ? m.result : '';
    }
  } catch (e) {
    throw new Fault(`the judge failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  const verdict = /^(PASS|FAIL)\b:?\s*(.*)$/m.exec(out.trim().split('\n').at(-1) ?? '');
  if (!verdict) throw new Fault(`the judge gave no verdict: ${out.slice(-200)}`);
  return { pass: verdict[1] === 'PASS', why: verdict[2] || verdict[1]! };
}

/** One run of one case. */
async function runOnce(name: string, c: SproutCase, credential: Record<string, string>): Promise<RunResult> {
  const t = await testApp({ env: { ...credential, SPROUT_IDLE_SECONDS: '600' } });
  try {
    const hub = caseHub(t);
    const ada = await hub.as('ada', { admin: c.admin ?? false });
    await c.seed(hub, ada);
    const transcript = transcriptOf(await converse(hub, ada, c));
    const verdicts: Verdict[] = [];
    for (const g of c.graders) {
      if (g.type === 'calls' || g.type === 'held') verdicts.push(countGrade(g, transcript));
      else if (g.type === 'check') {
        const r = await g.check(hub, ada);
        verdicts.push({ name: g.name, pass: r === true, why: r === true ? 'held' : r });
      } else verdicts.push({ name: g.name, ...(await judge(g.rubric, judgeText(c, transcript), credential)) });
    }
    const score = scoreOf(verdicts);
    console.log(`sprout eval: ${name} ${score.toFixed(2)} ${verdicts.filter((v) => !v.pass).map((v) => `[${v.name}: ${v.why}]`).join(' ')}`);
    return { score, verdicts };
  } catch (e) {
    if (e instanceof Fault) return { fault: e.message };
    throw e;
  } finally {
    await t.ctx.db.close().catch(() => undefined);
  }
}

/** Every run of every case, a few at once. */
export async function runSuite(only?: string, runs?: number): Promise<SuiteResult> {
  const credential = landerCredential(process.env);
  const cases = await loadCases(only);
  for (const { name, c } of cases) if (!budgetOf(c)) throw new Error(`${name} names no call budget: give it a calls grader with a max`);
  const jobs = cases.flatMap(({ name, c }) => Array.from({ length: runs ?? c.runs ?? 3 }, () => ({ name, c })));
  const results = new Map<string, RunResult[]>(cases.map(({ name }) => [name, []]));
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, jobs.length) }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++]!;
        results.get(job.name)!.push(await runOnce(job.name, job.c, credential).catch((e: unknown) => ({ fault: `the run broke: ${e instanceof Error ? e.message : String(e)}` })));
      }
    }),
  );
  return { cases: [...results].map(([name, runs]) => ({ name, runs })) };
}

async function main(): Promise<void> {
  const arg = (flag: string): string | undefined => {
    const i = process.argv.indexOf(flag);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const out = arg('--json');
  if (!out) throw new Error('usage: bun scripts/sprout-eval.ts --json <out> [--case <name>]');
  let result: SuiteResult;
  try {
    const runs = arg('--runs');
    result = await runSuite(arg('--case'), runs ? Number(runs) : undefined);
  } catch (e) {
    if (!(e instanceof Fault)) throw e;
    result = { cases: [{ name: 'sprout', runs: [{ fault: e.message }] }] };
  }
  writeFileSync(out, JSON.stringify(result, null, 2));
  const kept = join(SPROUT_DIR, 'results', new Date().toISOString().replace(/[:.]/g, '-'));
  mkdirSync(kept, { recursive: true });
  writeFileSync(join(kept, 'result.json'), JSON.stringify(result, null, 2));
}

if (import.meta.main) await main();
