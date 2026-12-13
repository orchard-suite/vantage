/**
 * The eval hub: a real hub for every run of every case in evals/. No model
 * stands in for the hub, so a case reads what the hub would answer, and an
 * answer costs nothing. It listens on the port in VANTAGE_EVAL_HUB_PORT,
 * which the eval judge picks free for each run, so two runs at once never
 * share one. The harness hands a scaffold no environment, so the judge also
 * writes the port to `evals/.port` in the copy of the tree it runs in, and
 * a case's scaffold reads it beside its own folder.
 *
 * A case's scaffold asks for a hub of its own (`POST /seed/<case>`, with
 * the run's workspace as the body). The eval hub starts a process for it:
 * a fresh hub over PGlite, which runs the case's `seed.ts`, serves on a
 * free port, and ends with its run. The eval hub answers the hub link the
 * plugin's MCP server reads, as `vantage login` would write it:
 * `{"url": ..., "token": ...}`. The token is an
 * agent's, acting for the person the seed names (Ada Example unless it
 * says), so every call lands as an agent's would. Each run has its own
 * hub, so runs never see each other's writes.
 *
 * A grader cannot ask the hub what a run left in it, so the eval hub keeps
 * each run's calls where a grader reads a file: `.hub/calls.md` in the
 * run's workspace, each tool call the hub took with its answer. A file a
 * call attached is kept beside it as it was sent, in `.hub/files/`. The
 * run's own replies are kept in `.hub/reply.md` by the plugin's stop hook,
 * every one of them: on a real hub a reply can be sent back for one more
 * line, and a grader reads what the person read.
 *
 *   VANTAGE_EVAL_HUB_PORT=<port> bun scripts/eval-hub.ts   serve until stopped
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { INSTALL_HEADER, RUN_HEADER, RUN_KIND_HEADER } from '../packages/mcp/src/bridge.ts';
import { testApp, type TestApp, type TestOptions } from '../packages/hub/src/testing.ts';
import { createAgent } from '../packages/hub/src/auth/agents.ts';
import { createToken } from '../packages/hub/src/auth/tokens.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { maybe } from '../packages/hub/src/db/db.ts';
import { caseHub, type Caller, type CaseHub } from '../packages/hub/src/evals/case-hub.ts';
import { setTimeZone } from '../packages/hub/src/day.ts';

export type { Caller, CaseHub };

/** The variable that names the eval hub's port, to the hub and to each case's scaffold. */
export const EVAL_HUB_PORT_ENV = 'VANTAGE_EVAL_HUB_PORT';
/** The file in the cases' folder that names the eval hub's port to each case's scaffold. */
export const EVAL_HUB_PORT_FILE = '.port';
/** The folder of the cases. */
export const EVAL_DIR = join(import.meta.dir, '..', 'evals');
/** The file in a run's workspace that holds the calls its hub took, for a grader to read. */
export const CALLS_FILE = '.hub/calls.md';
/** The file in a run's workspace that holds every reply the run sent, in order: the plugin's own stop hook keeps it there when the judge names it. It starts empty, so a run that never ended a turn is graded on no reply. */
export const REPLY_FILE = '.hub/reply.md';
/** The folder in a run's workspace that holds each file the run attached to an item, by its name, as text a grader reads. */
export const FILES_DIR = '.hub/files';
/** Where every seeded hub says it lives, so a link in an answer reads the same in every run. */
export const PUBLIC_URL = 'https://hub.example.com';

/** How a run signs in, when not as Ada's agent in a session of its own. */
export interface SignIn {
  /** The person the run's agent acts for; Ada when absent. */
  readonly who?: Caller;
  /** The name of the agent the run signs in as: a job's template. `vantage`, as on a laptop, when absent. */
  readonly agent?: string;
  /** The run's name at the hub when a job's fire started it: the eval hub stands where the job runtime does, and gives the run its fire's name. */
  readonly run?: string;
  /** What started a background run, as its bridge would say it: `delegation:<number>` or `routine:<id>`. A session a person started names none. */
  readonly runKind?: string;
  /** A workspace job's run: the install that fired it. The run signs in as its template's agent (`agent`), with a token over the template's installs that `who`, an org admin, made. */
  readonly install?: string;
  /** Files the run finds in its workspace, by path: what a job's runtime hands a run, such as what fired it. */
  readonly files?: Readonly<Record<string, string>>;
}

/** What a seed asks of the rig beside the hub. */
export interface Rig {
  /** The id of the agent the run signs in as when it acts for this person: a seed names it where the hub wants an agent, as in a delegation. */
  agent(who: Caller): Promise<string>;
}

/** What a case's `seed.ts` exports as its default: the world its run starts in. */
export interface Seed {
  /** Whether Ada administers the hub; a member when absent. */
  readonly admin?: boolean;
  /** Settings and a network the hub starts with: a job case names its catalog and its runtime here. */
  readonly options?: () => TestOptions;
  /** The names of the files the case's graders read from what the run attaches. Each starts empty in the run's files folder, so a run that attaches none is graded on an empty file. */
  readonly attaches?: readonly string[];
  /** Puts in the hub what the case reads, through the hub's own tools and stores. */
  seed(hub: CaseHub, ada: Caller, rig: Rig): Promise<SignIn | void>;
}

/** A hub link, as the plugin's MCP server reads it. */
export interface HubLink {
  readonly url: string;
  readonly token: string;
}

/** The cases: each folder of evals/ that holds a seed. */
export function seededCases(dir = EVAL_DIR): string[] {
  return readdirSync(dir)
    .filter((name) => existsSync(join(dir, name, 'seed.ts')))
    .sort();
}

/** A case's seed, loaded from its folder. */
export async function seedOf(name: string, dir = EVAL_DIR): Promise<Seed> {
  const loaded = (await import(join(dir, name, 'seed.ts'))) as { default?: Seed };
  if (typeof loaded.default?.seed !== 'function') throw new Error(`evals/${name}/seed.ts exports no seed as its default`);
  return loaded.default;
}

/** The zone every case's estate reads its clock in, so an answer gives a time as a person there reads it, never as the machine keeps it. */
const TIME_ZONE = 'Europe/Paris';

/** A seeded hub and how its run reaches it: the token it signs in with, the headers its runtime sends with every call, and the files it starts with. */
export interface Seeded {
  readonly t: TestApp;
  readonly hub: CaseHub;
  readonly token: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly files: Readonly<Record<string, string>>;
}

/** A fresh hub for one run of a case, seeded. */
export async function seeded(seed: Seed): Promise<Seeded> {
  const options = seed.options?.() ?? {};
  const t = await testApp({ ...options, env: { PUBLIC_URL, TIME_ZONE, ...(options.env ?? {}) } });
  setTimeZone(TIME_ZONE);
  const hub = caseHub(t.ctx);
  const ada = await hub.as('ada', { admin: seed.admin ?? false });
  const agents = new Map<string, string>();
  const agent = async (who: Caller): Promise<string> => {
    const made = agents.get(who.userId) ?? (await createAgent(t.ctx.db, { orgId: DEFAULT_ORG, userId: who.userId, name: 'vantage', client: 'claude-code', host: 'node-1' })).id;
    agents.set(who.userId, made);
    return made;
  };
  const signIn = (await seed.seed(hub, ada, { agent })) ?? {};
  const who = signIn.who ?? ada;
  const headers = { ...(signIn.run ? { [RUN_HEADER]: signIn.run } : {}), ...(signIn.runKind ? { [RUN_KIND_HEADER]: signIn.runKind } : {}), ...(signIn.install ? { [INSTALL_HEADER]: signIn.install } : {}) };
  return { t, hub, token: await tokenOf(t, signIn, who, agent), headers, files: signIn.files ?? {} };
}

/** The token a run signs in with: its person's own for a session or a personal job, and one over its template's installs for a workspace job. */
async function tokenOf(t: TestApp, signIn: SignIn, who: Caller, laptop: (who: Caller) => Promise<string>): Promise<string> {
  const db = t.ctx.db;
  if (signIn.install) {
    if (!signIn.agent) throw new Error("a workspace job's run names its template as agent");
    // A seed that granted the template's agent a delegation made that agent first (jobAgent): the token signs it in.
    const made = (await maybe<{ id: string }>(db, "select id from agents where org_id = $1 and user_id = $2 and name = $3 and client = 'token' and revoked_at is null order by created_at limit 1", [DEFAULT_ORG, who.userId, signIn.agent])) ?? (await createAgent(db, { orgId: DEFAULT_ORG, userId: who.userId, name: signIn.agent, client: 'token' }));
    return (await createToken(db, { orgId: DEFAULT_ORG, userId: who.userId, kind: 'automation', scope: { reach: 'installs', role: 'author' }, name: signIn.agent, agentId: made.id })).plaintext;
  }
  const agentId = signIn.agent ? (await createAgent(db, { orgId: DEFAULT_ORG, userId: who.userId, name: signIn.agent, client: 'claude-code', host: 'node-1' })).id : await laptop(who);
  return (await createToken(db, { orgId: DEFAULT_ORG, userId: who.userId, kind: 'personal', name: `${signIn.agent ?? 'vantage'} on node-1`, agentId })).plaintext;
}

interface ToolCall {
  readonly name: string;
  readonly arguments: unknown;
}

/** The tool call a request to the hub's MCP door makes, when it makes one. */
export function toolCallOf(body: unknown): ToolCall | undefined {
  if (!body || typeof body !== 'object' || !('method' in body) || body.method !== 'tools/call' || !('params' in body)) return undefined;
  const params = body.params;
  if (!params || typeof params !== 'object' || !('name' in params) || typeof params.name !== 'string') return undefined;
  return { name: params.name, arguments: 'arguments' in params ? params.arguments : {} };
}

/** A tool call's answer as a grader reads it: its text, a word for each picture or file, and whether the hub refused. */
export function answerOf(body: unknown): string {
  const result = body && typeof body === 'object' && 'result' in body ? body.result : undefined;
  if (!result || typeof result !== 'object' || !('content' in result) || !Array.isArray(result.content)) return '(no answer)';
  const parts = (result.content as { type?: string; text?: string }[]).map((c) => (c.type === 'text' ? (c.text ?? '') : `(a ${c.type === 'image' ? 'picture' : 'file'})`));
  return `${'isError' in result && result.isError === true ? '(refused) ' : ''}${parts.join('\n')}`;
}

/** JSON text as a value, or nothing when it is not JSON. */
function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** The files a tool call attaches to items, by name: the bytes are kept beside the calls, and the call is kept without them. */
export function attachedIn(call: ToolCall): { readonly call: ToolCall; readonly files: readonly { readonly name: string; readonly body: Buffer }[] } {
  const files: { name: string; body: Buffer }[] = [];
  const less = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(less);
    if (!value || typeof value !== 'object') return value;
    const entries = Object.entries(value).map(([k, v]): [string, unknown] => {
      if (k !== 'attach' || !v || typeof v !== 'object' || !('name' in v) || !('data' in v) || typeof v.name !== 'string' || typeof v.data !== 'string') return [k, less(v)];
      const name = basename(v.name);
      files.push({ name, body: Buffer.from(v.data, 'base64') });
      return [k, { ...v, data: `(the file, kept in ${FILES_DIR}/${name})` }];
    });
    return Object.fromEntries(entries);
  };
  return { call: { name: call.name, arguments: less(call.arguments) }, files };
}

/** How much of an answer the calls file keeps: a judge reads what a run sent in full, and enough of each answer to see what the hub said. */
export const ANSWER_KEPT = 2_000;

/** One call as the calls file holds it. */
export function callText(n: number, call: ToolCall, answer: string): string {
  const kept = answer.length > ANSWER_KEPT ? `${answer.slice(0, ANSWER_KEPT)}\n(and ${answer.length - ANSWER_KEPT} more characters)` : answer;
  return `## Call ${n}: ${call.name}\n\nInput:\n\n${JSON.stringify(call.arguments, null, 1)}\n\nAnswer:\n\n${kept}\n\n`;
}

/** How long a run that beat may go unheard before its hub is let go. A bridge beats every 15 seconds while its session lives, and a hub counts a run lost after three unheard (VAN-3080). */
export const LOST_AFTER_MS = 60_000;

/** What `serveRun` takes: the headers the run's runtime sends, its workspace, and what to do once the run is over. */
export interface RunOptions {
  readonly headers?: Readonly<Record<string, string>>;
  readonly workspace?: string;
  /** Called once, when the run's bridge ended its run as its session closed, or beat and then went unheard: nothing calls this hub again. */
  readonly over?: (why: 'ended' | 'lost') => void;
  readonly lostAfterMs?: number;
}

/** Serves one seeded hub: each request goes to it with the headers the run's runtime sends, and each tool call, with the files it attached, is kept in the run's workspace. When the run is over it says so once, through `over`. */
export function serveRun(t: Pick<TestApp, 'app'>, opts: RunOptions): ReturnType<typeof Bun.serve> {
  let n = 0;
  let beat = false;
  let heard = Date.now();
  let done = false;
  const lostAfter = opts.lostAfterMs ?? LOST_AFTER_MS;
  const over = (why: 'ended' | 'lost'): void => {
    if (done) return;
    done = true;
    clearInterval(watch);
    opts.over?.(why);
  };
  const watch = setInterval(() => {
    if (beat && Date.now() - heard > lostAfter) over('lost');
  }, lostAfter / 4);
  watch.unref?.();
  const calls = opts.workspace ? join(opts.workspace, CALLS_FILE) : undefined;
  if (calls) {
    mkdirSync(dirname(calls), { recursive: true });
    appendFileSync(calls, '# The calls this run made to the hub\n\nEach call the hub took, in order, with its answer. A run that made none has none below.\n\n');
  }
  return Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    async fetch(req) {
      // The hub answers plain, never compressed, so a call's answer reads as text.
      const headers = new Headers(req.headers);
      headers.delete('accept-encoding');
      for (const [name, value] of Object.entries(opts.headers ?? {})) headers.set(name, value);
      const sent = new Request(req, { headers });
      const path = new URL(req.url).pathname;
      heard = Date.now();
      if (path === '/api/v1/runs/beat') beat = true;
      const call = calls && req.method === 'POST' && path === '/mcp' ? toolCallOf(await sent.clone().json().catch(() => undefined)) : undefined;
      const res = await t.app.fetch(sent);
      // The bridge ends its run as its session closes: once that is answered, the run is over.
      if (req.method === 'POST' && path === '/api/v1/runs/end') setTimeout(() => over('ended'), 0);
      if (!call || !calls || !opts.workspace) return res;
      const answered = await res.text();
      const kept = attachedIn(call);
      for (const file of kept.files) {
        mkdirSync(join(opts.workspace, FILES_DIR), { recursive: true });
        writeFileSync(join(opts.workspace, FILES_DIR, file.name), file.body);
      }
      appendFileSync(calls, callText(++n, kept.call, answerOf(parsed(answered))));
      return new Response(answered, { status: res.status, headers: res.headers });
    },
  });
}

/** The path that lists the runs whose hub stopped before its run was over, as a JSON list of `{ name, why }`. */
export const LOST_PATH = '/lost';

/** The header of a seed's answer that names the process that holds the run's hub. */
export const PID_HEADER = 'x-hub-pid';

/** The argument that makes this script one run's hub. */
const ONE = '--one';

/**
 * One run's hub, as a process of its own: seeds the case, serves it on a
 * free port, says where on its first line of output, and ends when the run
 * is over or the eval hub that started it is gone.
 */
async function serveOne(name: string, workspace: string): Promise<void> {
  const seed = await seedOf(name);
  const { t, token, headers, files } = await seeded(seed);
  const starts = { [REPLY_FILE]: '', ...Object.fromEntries((seed.attaches ?? []).map((file) => [join(FILES_DIR, file), ''])), ...files };
  for (const [path, text] of workspace ? Object.entries(starts) : []) {
    mkdirSync(dirname(join(workspace, path)), { recursive: true });
    writeFileSync(join(workspace, path), text);
  }
  const hub = serveRun(t, {
    headers,
    ...(workspace ? { workspace } : {}),
    over: (why) => {
      console.error(`eval hub: ${name} on port ${hub.port} is over (${why === 'ended' ? 'its session closed' : 'its beats stopped'})`);
      // The answer to the call that ended the run goes out first.
      void Promise.resolve(hub.stop()).finally(() => process.exit(0));
    },
  });
  process.stdin.on('end', () => process.exit(0)).resume();
  console.log(JSON.stringify({ url: `http://127.0.0.1:${hub.port}`, token } satisfies HubLink));
}

/** The hub link a run's hub writes, read from all it writes: nothing when it ends before one. Every other line it writes is passed on, so its output never backs up. */
function linkFrom(stream: ReadableStream<Uint8Array>): Promise<string | undefined> {
  return new Promise((resolve) => {
    void (async () => {
      const decoder = new TextDecoder();
      let text = '';
      const reader = stream.getReader();
      for (let read = await reader.read(); !read.done; read = await reader.read()) {
        text += decoder.decode(read.value, { stream: true });
        for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n')) {
          const line = text.slice(0, at);
          text = text.slice(at + 1);
          if (line.startsWith('{"url":')) resolve(line);
          else console.error(line);
        }
      }
      resolve(undefined);
    })();
  });
}

/**
 * Serves the eval hub until the process stops. It holds no hub itself:
 * each run's hub is a process of its own, so a run's memory goes back when
 * the run ends, and a hub that falls over takes one run with it, which
 * `LOST_PATH` names, never the suite.
 */
function serve(): void {
  const port = Number(process.env[EVAL_HUB_PORT_ENV]);
  if (!Number.isInteger(port) || port <= 0) throw new Error(`${EVAL_HUB_PORT_ENV} names no port`);
  const lost: { name: string; why: string }[] = [];
  const live = new Set<Bun.Subprocess>();
  Bun.serve({
    hostname: '127.0.0.1',
    port,
    idleTimeout: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (req.method === 'GET' && path === LOST_PATH) return Response.json(lost);
      const name = /^\/seed\/([a-z0-9-]+)$/.exec(path)?.[1];
      if (req.method !== 'POST' || !name) return new Response('POST /seed/<case>, with the run\'s workspace as the body', { status: 404 });
      const workspace = (await req.text()).trim();
      // Its input stays open as long as this process lives, so a hub never outlives the eval hub.
      const one = Bun.spawn(['bun', import.meta.path, ONE, name, workspace], { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' });
      live.add(one);
      let linked = false;
      void one.exited.then((code) => {
        live.delete(one);
        if (code === 0 || !linked) return;
        lost.push({ name, why: `its hub stopped (exit ${code}) before its run was over` });
        console.error(`eval hub: the hub of a run of ${name} stopped (exit ${code}) before its run was over`);
      });
      const link = await linkFrom(one.stdout);
      if (link === undefined) {
        console.error(`eval hub: ${name} was not seeded (exit ${await one.exited})`);
        return new Response(`the seed of ${name} failed; the eval hub's own output says why`, { status: 500 });
      }
      linked = true;
      console.log(`eval hub: ${name} seeded on ${(JSON.parse(link) as HubLink).url}`);
      return new Response(link, { headers: { 'content-type': 'application/json', [PID_HEADER]: String(one.pid) } });
    },
  });
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.on(signal, () => {
      for (const one of live) one.kill();
      process.exit(0);
    });
  console.log(`eval hub on http://127.0.0.1:${port}`);
}

if (import.meta.main) {
  const [mode, name, workspace] = process.argv.slice(2);
  if (mode === ONE && name) await serveOne(name, workspace ?? '');
  else serve();
}
