/**
 * Runs Sprout's own eval cases (VAN-5042 point 21): each run of a case gets
 * a hub in memory of its own, seeded for the case, whose chats run on the
 * runner a sandbox runs, as a plain process (host.ts), with the
 * instructions and tools the hub hands a sandbox. The person writes the
 * case's messages through the hub's own API; the graders read what the
 * conversation kept. The eval gate runs it, on the runner's own credential
 * (scripts/sprout-eval.ts).
 *
 * A fault of the machinery (a model call that failed, a turn that never
 * ended, a judge with no verdict) is reported as a fault, never as a score.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { AppContext } from '../../context.ts';
import type { Config } from '../../config.ts';
import { DEFAULT_ORG } from '../../auth/authenticate.ts';
import { currentKey } from '../../ai-key.ts';
import { caseHub } from '../../evals/case-hub.ts';
import { noNetwork, scratchContext, tighten } from '../../scratch.ts';
import { SPROUT_API, type Answer, type ConversationEvent, type ConversationSummary } from '../contract.ts';
import { credentialEnv, processEnv } from '../credential.ts';
import { ESTATE, personaLayer, saveLayer } from '../layers.ts';
import { DEFAULT_PERSONA } from '../personas.ts';
import { RUNTIME_ENV, type ListedTemplate } from '../shared-runtime.ts';
import { fakeStore, STORE_GATE, type FakeStore } from '../../files/fake-store.ts';
import { setSwitch } from '../../live/switches.ts';
import { putSecret } from '../../secrets.ts';
import { eventsAfter } from '../store.ts';
import { budgetOf, countGrade, judgeText, MACHINERY, scoreOf, transcriptOf, type Caller, type CaseHub, type SproutCase, type Verdict } from './case.ts';
import { CASES } from './cases/index.ts';
import { verdictOf } from './verdict.ts';
import { serveHub, type ServedHub } from './host.ts';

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

/** The cases a run takes: every one, or the one named. */
export function casesOf(only?: string): { name: string; c: SproutCase }[] {
  const cases = Object.entries(CASES)
    .filter(([name]) => !only || name === only)
    .map(([name, c]) => ({ name, c }));
  for (const { name, c } of cases) if (!budgetOf(c)) throw new Error(`${name} names no call budget: give it a calls grader with a max`);
  return cases;
}

/** How the person answers what Sprout asks. */
function answerOf(e: Extract<ConversationEvent, { kind: 'ask' }>, reply: string): Answer {
  if (e.body.kind === 'question') return { answers: Object.fromEntries(e.body.questions.map((q) => [q.question, reply])) };
  if (e.body.kind === 'plan') return { allow: true };
  return { saved: false };
}

/** Runs the case's messages through the hub to Sprout on the runner, as its person, and answers what the conversation kept. */
async function converse(hub: CaseHub, served: ServedHub, ada: Caller, c: SproutCase, model = ''): Promise<ConversationEvent[]> {
  const { ctx } = hub;
  const token = await served.token(ada.principal);
  const call = async (path: string, body: unknown): Promise<Record<string, unknown>> => {
    const res = await fetch(`${served.url}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, origin: served.url, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Fault(`the hub refused ${path}: ${res.status} ${text.slice(0, 300)}`);
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  };
  // A case with no messages runs the conversation its seed opened through the hub, as a comment that calls Sprout opens one.
  const opened = c.messages.length ? undefined : (await ctx.db.query<{ id: string }>('select id from sprout_conversations where user_id = $1 order by created_at desc limit 1', [ada.userId]))[0];
  if (!c.messages.length && !opened) throw new Fault('the case sends no messages and its seed opened no conversation');
  const id = opened?.id ?? ((await call(SPROUT_API, model ? { model } : {})) as unknown as ConversationSummary).id;
  await served.run(id, ada.principal, model || undefined);
  const events = (): Promise<ConversationEvent[]> => eventsAfter(ctx.db, id, 0, 5000);
  const answered = new Set<string>();
  const turns: readonly (string | undefined)[] = c.messages.length ? c.messages : [undefined];
  for (const [i, text] of turns.entries()) {
    if (text !== undefined) await call(`${SPROUT_API}/${id}/send`, { type: 'send', text, ...(c.page ? { page: c.page } : {}) });
    const deadline = Date.now() + TURN_MS;
    for (;;) {
      const es = await events();
      for (const e of es) {
        if (e.kind !== 'ask' || answered.has(e.ask) || es.some((x) => x.kind === 'ask.answered' && x.ask === e.ask)) continue;
        answered.add(e.ask);
        await call(`${SPROUT_API}/${id}/send`, { type: 'answer', ask: e.ask, answer: answerOf(e, c.reply ?? 'Use your judgment.') });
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
  /** The settings that reach the model. */
  readonly credential: Readonly<Record<string, string>>;
  /** The model Sprout runs on; the hub's default when absent. */
  readonly model?: string | undefined;
}

const STORE_SECRET = 'file-gate';
const FILE_TOOLS: ListedTemplate = { key: 'files', title: 'Files', personal: true };
/** The runtime's settings of a hub whose people have a file store: the gate its tools answer at, over what `RUNTIME_ENV` names. */
const STORE_ENV = { JOB_RUNNER: JSON.stringify({ ...(JSON.parse(RUNTIME_ENV['JOB_RUNNER']!) as object), token: STORE_SECRET, gate: STORE_GATE }) };

/** The hub's fetch with the person's file store beside it; `rest` answers every other call. */
const withStore = (store: FakeStore, rest: typeof fetch): typeof fetch =>
  Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      return (await store.answer({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers)), body: typeof init?.body === 'string' ? init.body : undefined, raw: init?.body, signal: init?.signal })) ?? (await rest(input, init));
    },
    { preconnect: () => undefined },
  );

const CATALOG = 'https://catalog.example.com';
const CATALOG_SECRET = 'catalog-ask';
const CATALOG_ENV = { CATALOG_ASK: JSON.stringify({ url: CATALOG, token: CATALOG_SECRET, web: 'https://orrery.example.com' }) };

/** The hub's fetch with the case's catalog beside it, which answers the case's people alone, as the catalog does. */
const withCatalog = (holds: Readonly<Record<string, unknown>>, rest: typeof fetch): typeof fetch =>
  Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin !== CATALOG) return await rest(input, init);
      const answer = /^(ada|bob)@example\.com$/.test(url.searchParams.get('for') ?? '') ? holds[decodeURIComponent(url.pathname)] : undefined;
      return answer === undefined ? Response.json({ error: 'not found' }, { status: 404 }) : Response.json(answer);
    },
    { preconnect: () => undefined },
  );

/** One run of one case, on a hub in memory of its own. */
export async function runOnce(c: SproutCase, o: RunOptions): Promise<RunResult> {
  const files = c.files ? fakeStore() : undefined;
  if (files) {
    files.drive.clear();
    c.files!(files);
  }
  const store = files ? withStore(files, noNetwork()) : noNetwork();
  const { ctx, hub: served } = await serveHub(async (url) => ({ ...(await scratchContext({ env: { ...o.credential, PUBLIC_URL: url, ...RUNTIME_ENV, ...(files ? STORE_ENV : {}), ...(c.catalog ? CATALOG_ENV : {}) }, fetch: c.catalog ? withCatalog(c.catalog, store) : store })), loose: true as const }));
  const hub = caseHub(ctx);
  try {
    // The runtime's own agent is a Platform admin's, who turns the shared host on before the case is seeded.
    const graft = (await hub.as('graft', { admin: true })).principal;
    await served.share(graft, [...(c.templates ?? []), ...(files ? [FILE_TOOLS] : [])]);
    if (files) {
      await putSecret(ctx.db, ctx.config.SECRETS_KEY, graft.orgId, STORE_SECRET, 'gate-token');
      await setSwitch(ctx, graft, FILE_TOOLS.key, { on: true, version: 1 });
    }
    if (c.catalog) await putSecret(ctx.db, ctx.config.SECRETS_KEY, graft.orgId, CATALOG_SECRET, 'catalog-token');
    const ada = await hub.as('ada', { admin: c.admin ?? false });
    if (c.estate) await saveLayer(ctx.db, DEFAULT_ORG, ESTATE, c.estate, null);
    if (c.persona || c.called) await saveLayer(ctx.db, DEFAULT_ORG, personaLayer(DEFAULT_PERSONA), c.persona ?? '', null, { called: c.called });
    await c.seed(hub, ada);
    tighten(ctx);
    const transcript = c.act ? await c.act(hub, ada) : transcriptOf(await converse(hub, served, ada, c, o.model));
    const verdicts: Verdict[] = [];
    let judging = 0;
    for (const g of c.graders) {
      if (g.type === 'calls' || g.type === 'held' || g.type === 'answers' || g.type === 'late') verdicts.push(countGrade(g, transcript));
      else if (g.type === 'check') {
        const r = await g.check(hub, ada, files);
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
    await served.close();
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
  /** Told of each run as it ends. */
  readonly ran?: (name: string, r: RunResult) => void;
}

/** Every run of every case, a few at once. */
export async function runSuite(o: SuiteOptions): Promise<SuiteResult> {
  const cases = casesOf(o.only);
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
