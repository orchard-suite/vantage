/**
 * A session reports its own run (VAN-3167): the session script and the
 * headers helper, run the way the host runs them, against a stand-in hub.
 * What the hub does with each call is covered beside
 * packages/hub/src/api/session.ts.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HERE = import.meta.dir;
const scratch = mkdtempSync(join(tmpdir(), 'vantage-session-'));
/** The scripts as the released zip carries them: no CLI beside them. */
const RELEASED = join(scratch, 'released', 'scripts');
mkdirSync(RELEASED, { recursive: true });
for (const f of ['session.sh', 'session-lib.sh', 'hub-lib.sh', 'mcp-headers.sh', 'paused.sh', 'spend.sh']) cpSync(join(HERE, f), join(RELEASED, f));

interface Call {
  readonly path: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}
const calls: Call[] = [];
let answer: (c: Call) => unknown = () => ({});
const hub = Bun.serve({
  port: 0,
  async fetch(req) {
    const call = { path: new URL(req.url).pathname, headers: Object.fromEntries(req.headers), body: await req.json().catch(() => undefined) };
    calls.push(call);
    return Response.json(answer(call));
  },
});
const HUB = `http://localhost:${hub.port}`;
const sleepers: Bun.Subprocess[] = [];
afterAll(() => {
  void hub.stop(true);
  for (const s of sleepers) s.kill();
  rmSync(scratch, { recursive: true, force: true });
});

// The start hook sets up the machine's listener: a test's never reaches the real login agents.
const fakes = join(scratch, 'bin');
mkdirSync(fakes, { recursive: true });
for (const name of ['launchctl', 'systemctl']) {
  writeFileSync(join(fakes, name), '#!/bin/sh\nexit 0\n');
  chmodSync(join(fakes, name), 0o755);
}

let n = 0;
/** One Claude process: a live process to stand for it, and a home of its own. */
function machine(opts: { readonly link?: string } = {}) {
  const home = join(scratch, `home-${n++}`);
  mkdirSync(join(home, 'config', 'vantage'), { recursive: true });
  if (opts.link) writeFileSync(join(home, 'config', 'vantage', 'hub.json'), JSON.stringify({ url: opts.link, token: 'vt_saved' }, null, 2));
  const claude = Bun.spawn(['sleep', '120']);
  sleepers.push(claude);
  const env = { PATH: `${fakes}:${process.env['PATH'] ?? ''}`, HOME: home, XDG_STATE_HOME: join(home, 'state'), XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'), CLAUDE_PID: String(claude.pid), CLAUDE_PROJECT_DIR: home, VANTAGE_BEAT_SECONDS: '1' };
  const dir = join(home, 'state', 'vantage', 'sessions', String(claude.pid));
  const run = async (script: string, args: readonly string[], input?: unknown, from = HERE, more: Record<string, string> = {}): Promise<string> => {
    const p = Bun.spawn(['sh', join(from, script), ...args], { env: { ...env, ...more }, stdin: input === undefined ? 'ignore' : Buffer.from(JSON.stringify(input)), stdout: 'pipe', stderr: 'ignore' });
    const out = await new Response(p.stdout).text();
    await p.exited;
    return out;
  };
  return {
    claude,
    dir,
    hook: (cmd: string, input?: unknown, from?: string, more?: Record<string, string>) => run('session.sh', [cmd], input, from, more),
    loop: (from?: string) => Bun.spawn(['sh', join(from ?? HERE, 'session.sh'), 'loop', String(claude.pid)], { env, stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' }),
    headers: async (from?: string) => JSON.parse(await run('mcp-headers.sh', [], undefined, from)) as Record<string, string>,
    helperEnv: { ...env, CLAUDE_CODE_MCP_SERVER_URL: `${HUB}/mcp` },
    file: (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : undefined),
  };
}
/** The helper, as Claude Code runs it for the hub's server. */
async function helper(m: ReturnType<typeof machine>, from = HERE): Promise<Record<string, string>> {
  const p = Bun.spawn(['sh', join(from, 'mcp-headers.sh')], { env: m.helperEnv, stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' });
  const out = await new Response(p.stdout).text();
  await p.exited;
  // The machine's listener key rides beside the run's (mcp-headers.test.ts).
  const { 'x-vantage-listener-key': _listener, ...sent } = JSON.parse(out) as Record<string, string>;
  return sent;
}
/** Waits for the calls to a route, since a hook sends in the background. */
async function called(path: string, count = 1, from = 0): Promise<Call[]> {
  for (let i = 0; i < 100; i++) {
    const found = calls.slice(from).filter((c) => c.path === `/api/v1/session/${path}`);
    if (found.length >= count) return found;
    await Bun.sleep(50);
  }
  throw new Error(`no ${count} call(s) to ${path}: ${JSON.stringify(calls.slice(from).map((c) => c.path))}`);
}

describe("a session's run and key", () => {
  test('the first hook keeps the session as the run, with a key only its person reads; a later session in the same process keeps the run', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    expect(m.file('run')).toBe('session-1');
    expect(m.file('key')).toMatch(/^[0-9a-f]{64}$/);
    expect(statSync(m.dir).mode & 0o077).toBe(0);
    expect(statSync(join(m.dir, 'key')).mode & 0o077).toBe(0);
    expect(JSON.parse(m.file('seat')!)).toMatchObject({ app: 'claude', session: 'session-1' });
    const key = m.file('key');
    await m.hook('start', { session_id: 'session-2', source: 'clear' });
    expect(m.file('run')).toBe('session-1');
    expect(m.file('key')).toBe(key);
  });

  test('the helper sends the run and its key, and keeps the hub its connection reaches', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    expect(await helper(m)).toEqual({ 'x-vantage-run': 'session-1', 'x-vantage-run-key': m.file('key')! });
    expect(m.file('hub')).toBe(HUB);
  });

  test('on a new session the helper runs first: it never waits, sends the key alone, and the hook keeps that key', async () => {
    const m = machine();
    const t0 = Date.now();
    const first = await helper(m);
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(first['x-vantage-run']).toBeUndefined();
    expect(first['x-vantage-run-key']).toMatch(/^[0-9a-f]{64}$/);
    expect(statSync(join(m.dir, 'key')).mode & 0o077).toBe(0);
    expect(m.file('hub')).toBe(HUB);
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    expect(m.file('key')).toBe(first['x-vantage-run-key']!);
    // The hook reports with the key its connection sent, so the hub ties the two.
    const from = calls.length;
    await m.hook('turn');
    const [turn] = await called('turn', 1, from);
    expect(turn!.headers).toMatchObject({ 'x-vantage-run': 'session-1', authorization: `Bearer vrk_${first['x-vantage-run-key']!}` });
    // A connection made again after the hook names the run too.
    expect(await helper(m)).toEqual({ 'x-vantage-run': 'session-1', 'x-vantage-run-key': first['x-vantage-run-key']! });
  });

  test('a process whose first hook never kept its session keeps it at its next hook, and reports before the tool runs', async () => {
    const m = machine();
    // The connection came with no run: a process that outlived the plugin it started with.
    const first = await helper(m);
    expect(first['x-vantage-run']).toBeUndefined();
    expect(m.file('run')).toBeUndefined();
    const from = calls.length;
    await m.hook('turn', { session_id: 'session-1', hook_event_name: 'PreToolUse', tool_name: 'mcp__vantage__vantage_item' });
    expect(m.file('run')).toBe('session-1');
    expect(m.file('key')).toBe(first['x-vantage-run-key']!);
    // Sent before the hook returned, with the key the connection sent, so the hub ties the two before the tool's call.
    const turns = calls.slice(from).filter((c) => c.path === '/api/v1/session/turn');
    expect(turns).toHaveLength(1);
    expect(turns[0]!.headers).toMatchObject({ 'x-vantage-run': 'session-1', authorization: `Bearer vrk_${first['x-vantage-run-key']!}` });
    expect(await helper(m)).toEqual({ 'x-vantage-run': 'session-1', 'x-vantage-run-key': first['x-vantage-run-key']! });
  });

  test('a prompt keeps a session no first hook kept, and reports before the turn goes on', async () => {
    const m = machine();
    await helper(m);
    const from = calls.length;
    await m.hook('prompt', { session_id: 'session-1', hook_event_name: 'UserPromptSubmit', prompt: 'File what you did' });
    expect(m.file('run')).toBe('session-1');
    expect(calls.slice(from).filter((c) => c.path === '/api/v1/session/turn')).toHaveLength(1);
  });

  test('a hook with no session it can keep sends nothing', async () => {
    const m = machine();
    await helper(m);
    const from = calls.length;
    await m.hook('turn', { hook_event_name: 'PreToolUse' });
    await Bun.sleep(200);
    expect(m.file('run')).toBeUndefined();
    expect(calls.slice(from)).toHaveLength(0);
  });

  test('the helper and the first hook at the same moment keep one key', async () => {
    const m = machine();
    const [sent] = await Promise.all([helper(m), m.hook('start', { session_id: 'session-1', source: 'startup' })]);
    expect(sent['x-vantage-run-key']).toBe(m.file('key')!);
  });

  test('what a dead process with the same id left is not this session', async () => {
    const m = machine();
    mkdirSync(m.dir, { recursive: true });
    writeFileSync(join(m.dir, 'born'), 'Mon Jan  1 00:00:00 2024');
    writeFileSync(join(m.dir, 'run'), 'someone-elses-session');
    writeFileSync(join(m.dir, 'key'), 'k'.repeat(64));
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    expect(m.file('run')).toBe('session-1');
    expect(m.file('key')).not.toBe('k'.repeat(64));
  });

  test('the saved token still rides to its own hub, beside the run', async () => {
    const m = machine({ link: HUB });
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    expect(await helper(m)).toEqual({ Authorization: 'Bearer vt_saved', 'x-vantage-run': 'session-1', 'x-vantage-run-key': m.file('key')! });
  });
});

describe("a session's hooks", () => {
  test('a prompt names the run once and tells the hub of every turn, so a woken turn counts; a stop hands it to the person', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    await helper(m);
    const from = calls.length;
    await m.hook('prompt', { session_id: 'session-1', hook_event_name: 'UserPromptSubmit', prompt: 'Cache the "prices"\nthen the rest \\ of it' });
    const [name] = await called('name', 1, from);
    expect(name!.body).toEqual({ title: 'Cache the "prices"\nthen the rest \\ of it' });
    // The key is the call's bearer, so a front door lets it through as it does a token.
    expect(name!.headers).toMatchObject({ 'x-vantage-run': 'session-1', authorization: `Bearer vrk_${m.file('key')!}` });
    expect(name!.headers['x-vantage-run-key']).toBeUndefined();
    expect((await called('turn', 1, from))[0]!.body).toEqual({ turn: 'agent' });
    // A tool call in the same turn changes nothing; the run keeps its first name.
    await m.hook('turn');
    await Bun.sleep(300);
    expect(calls.slice(from).filter((c) => c.path !== '/api/v1/session/pulse')).toHaveLength(2);
    // The next prompt is a new turn, though the last one never handed it back (it paused on its own work): the hub hears it.
    await m.hook('prompt', { session_id: 'session-1', prompt: 'And another thing' });
    expect((await called('turn', 2, from))[1]!.body).toEqual({ turn: 'agent' });
    expect(calls.slice(from).filter((c) => c.path === '/api/v1/session/name')).toHaveLength(1);
    expect(await m.hook('stop', { session_id: 'session-1', hook_event_name: 'Stop' })).toBe('');
    expect(m.file('turn')).toBe('person');
    await m.hook('turn');
    expect((await called('turn', 3, from))[2]!.body).toEqual({ turn: 'agent' });
  });

  test('each prompt, tool call, and reply is counted by its second, with nothing of what it said, and sent as counts by a shipper the hook never waits on', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    await helper(m);
    const from = calls.length;
    const secret = 'the words of the prompt';
    await m.hook('prompt', { session_id: 'session-1', prompt: secret });
    await m.hook('turn', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'cat secrets' } });
    await m.hook('turn', { hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: '/x' } });
    await m.hook('stop', { session_id: 'session-1', hook_event_name: 'Stop' });
    const sent = await (async () => {
      for (let i = 0; i < 100; i++) {
        // Another test's shipper may still send for its own process: only this one's key counts.
        const got = calls.slice(from).filter((c) => c.path === '/api/v1/session/pulse' && c.headers['authorization'] === `Bearer vrk_${m.file('key')!}`);
        const total = got.flatMap((c) => (c.body as { seconds: [number, number][] }).seconds).reduce((a, [, n]) => a + n, 0);
        if (total >= 4) return got;
        await Bun.sleep(50);
      }
      throw new Error('the pulse never reached the hub');
    })();
    const seconds = sent.flatMap((c) => (c.body as { seconds: [number, number][] }).seconds);
    const now = Date.now() / 1000;
    expect(seconds.every(([at, n]) => Math.abs(at - now) < 30 && n >= 1)).toBe(true);
    expect(seconds.reduce((a, [, n]) => a + n, 0)).toBe(4);
    expect(sent[0]!.headers).toMatchObject({ 'x-vantage-run': 'session-1' });
    expect(JSON.stringify(sent.map((c) => c.body))).not.toContain('secret');
    // What was sent leaves the spool; one shipper runs for the process.
    expect(m.file('pulse') ?? '').toBe('');
  });

  test('a shipper whose session is gone ends when the hub does not take what is left, and never tries it forever', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    // No connection named a hub, so nothing it sends is ever taken.
    await m.hook('prompt', { session_id: 'session-1', prompt: 'Look at the login page' });
    for (let i = 0; i < 100 && !m.file('ship'); i++) await Bun.sleep(50);
    const shipper = Number(m.file('ship'));
    expect(shipper).toBeGreaterThan(0);
    m.claude.kill();
    await m.claude.exited;
    const alive = (): boolean => Bun.spawnSync(['kill', '-0', String(shipper)]).exitCode === 0;
    for (let i = 0; i < 200 && alive(); i++) await Bun.sleep(50);
    const left = alive();
    if (left) process.kill(shipper);
    expect(left).toBe(false);
  });

  test('a tool that asks the person makes the turn theirs while it waits, and the agent\'s once they answer', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    await helper(m);
    const from = calls.length;
    await m.hook('turn', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } });
    expect((await called('turn', 1, from))[0]!.body).toEqual({ turn: 'agent' });
    const ask = { hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: 'Rebuild the host?' }] } };
    await m.hook('turn', ask);
    expect((await called('turn', 2, from))[1]!.body).toEqual({ turn: 'person' });
    await m.hook('heard', { ...ask, hook_event_name: 'PostToolUse', tool_response: { answers: { 'Rebuild the host?': 'Yes' } } });
    expect((await called('turn', 3, from))[2]!.body).toEqual({ turn: 'agent' });
  });

  test('what a tool asks opens in the hub as the tool draws it, a secret by its label and never its value, and closes there once it closes in its app', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    await helper(m);
    const from = calls.length;
    const questions = [{ question: 'Did the "seed" run, {all} of it?\n\nRun it: `make seed`, café', header: 'Seed', options: [{ label: 'Yes, it did', description: 'I go on' }, { label: 'No' }], multiSelect: false }];
    const ask = { tool_name: 'AskUserQuestion', tool_use_id: 'toolu_1', tool_input: { questions } };
    await m.hook('turn', { hook_event_name: 'PreToolUse', ...ask });
    expect((await called('ask', 1, from))[0]!.body).toEqual({ call: 'toolu_1', kind: 'question', questions });
    const secret = { tool_name: 'mcp__app__request_secret', tool_use_id: 'toolu_2', tool_input: { value: 'hunter2', reason: 'to deploy', label: 'The deploy key' } };
    await m.hook('turn', { hook_event_name: 'PreToolUse', ...secret });
    expect((await called('ask', 2, from))[1]!.body).toEqual({ call: 'toolu_2', kind: 'secret', label: 'The deploy key' });
    await m.hook('heard', { hook_event_name: 'PostToolUse', ...ask, tool_response: { answers: {} } });
    expect((await called('ask-end', 1, from))[0]!.body).toEqual({ call: 'toolu_1' });
    // One turned down has no second hook of the same kind.
    await m.hook('failed', { hook_event_name: 'PostToolUseFailure', ...secret });
    expect((await called('ask-end', 2, from))[1]!.body).toEqual({ call: 'toolu_2' });
    // One nothing closed is let go of as the next prompt starts a turn.
    await m.hook('turn', { hook_event_name: 'PreToolUse', ...ask, tool_use_id: 'toolu_3' });
    await called('ask', 3, from);
    await m.hook('prompt', { session_id: 'session-1', prompt: 'Never mind' });
    expect((await called('ask-end', 3, from))[2]!.body).toEqual({});
    expect(JSON.stringify(calls.slice(from))).not.toContain('hunter2');
  });

  /** A checkout with one commit from before the session, and a shell call in it, run between its two hooks. */
  function checkout() {
    const repo = mkdtempSync(join(scratch, 'repo-'));
    const git = (...args: string[]): string => {
      const r = Bun.spawnSync(['git', '-C', repo, '-c', 'user.name=a', '-c', 'user.email=a@example.com', '-c', 'commit.gpgsign=false', ...args]);
      if (r.exitCode !== 0) throw new Error(r.stderr.toString());
      return r.stdout.toString().trim();
    };
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '-m', 'before', '--date=2026-01-01T00:00:00Z');
    // The log's own time is the committer's; a commit made before the call is minutes old.
    writeFileSync(join(repo, '.git', 'logs', 'HEAD'), readFileSync(join(repo, '.git', 'logs', 'HEAD'), 'utf8').replace(/> \d+ /, '> 1700000000 '));
    return { repo, git };
  }
  const shell = (id: string, command: string, cwd: string) => ({ tool_name: 'Bash', tool_use_id: id, cwd, tool_input: { command }, tool_response: { stdout: '', stderr: '' } });

  test('a shell call that commits quietly reports each commit it made, whole, from the folder it names, and never one from before it; one that commits nothing reports none', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    await helper(m);
    const from = calls.length;
    const { repo, git } = checkout();
    const looks = shell('toolu_1', `cd ${repo} && git log --grep commit`, scratch);
    await m.hook('turn', looks);
    await m.hook('heard', looks);
    // It is looked at behind the hook: its file is gone once it was.
    for (let i = 0; i < 100 && readdirSync(m.dir).some((f) => f.startsWith('call-')); i++) await Bun.sleep(50);
    expect(calls.slice(from).filter((c) => c.path === '/api/v1/session/commits')).toEqual([]);
    const call = shell('toolu_2', `W=${repo}; cd "$W"; git add -A && git commit -q -m "feat: board"`, scratch);
    await m.hook('turn', call);
    // The repository's pointer names this hub: the commit says whose work it is.
    git('remote', 'add', 'origin', 'https://git.example.com/shop/storefront.git');
    writeFileSync(join(repo, 'vantage.yaml'), `hub: ${HUB}\nworkspace: storefront\n`);
    writeFileSync(join(repo, 'Board "é".tsx'), 'x');
    git('add', '-A');
    git('commit', '-q', '-m', 'feat(shop): show a "cached" price\n\nPath C:\\shop\tso.\n\nFixes SW-12');
    await m.hook('heard', call);
    const sha = git('rev-parse', 'HEAD');
    const [made] = await called('commits', 1, from);
    expect(made!.body).toEqual({ shas: [sha], made: [{ sha, message: 'feat(shop): show a "cached" price\n\nPath C:\\shop so.\n\nFixes SW-12\n', files: ['Board "é".tsx', 'vantage.yaml'], repository: 'git.example.com/shop/storefront', workspace: 'storefront' }] });
    expect(made!.headers).toMatchObject({ 'x-vantage-run': 'session-1' });
    // A call that failed after it committed has no second hook: the end of the turn reports it.
    const failed = shell('toolu_3', `cd ${repo} && git commit -qm fix && false`, scratch);
    await m.hook('turn', failed);
    git('commit', '-q', '--allow-empty', '-m', 'fix');
    await m.hook('stop', { stop_hook_active: false });
    // A hub slow to answer is told again, so what counts is which commits it was told of, never how many times.
    const told = calls.slice(from).filter((c) => c.path === '/api/v1/session/commits').flatMap((c) => (c.body as { shas: string[] }).shas);
    expect(new Set(told)).toEqual(new Set([sha, git('rev-parse', 'HEAD')]));
  });

  test('a session resumed in a new process says when it opened, from the first line of its transcript that is its own, once', async () => {
    const m = machine();
    const transcript = join(scratch, `transcript-${n}.jsonl`);
    writeFileSync(transcript, [
      { type: 'summary', summary: 'Cache the prices' },
      { type: 'user', sessionId: 'session-1', forkedFrom: { sessionId: 'session-0', messageUuid: 'u1' }, timestamp: '2026-03-01T08:00:00.000Z' },
      { type: 'user', sessionId: 'session-1', timestamp: '2026-03-02T09:30:00.000Z' },
      { type: 'assistant', sessionId: 'session-1', timestamp: '2026-03-03T10:00:00.000Z' },
    ].map((l) => JSON.stringify(l)).join('\n') + '\n');
    await m.hook('start', { session_id: 'session-1', transcript_path: transcript, source: 'resume' });
    expect(m.file('opened')).toBe('2026-03-02T09:30:00.000Z');
    await helper(m);
    const from = calls.length;
    await m.hook('prompt', { session_id: 'session-1', transcript_path: transcript, prompt: 'File what you did' });
    expect((await called('opened', 1, from))[0]!.body).toEqual({ at: '2026-03-02T09:30:00.000Z' });
    await called('turn', 1, from);
    await m.hook('prompt', { session_id: 'session-1', transcript_path: transcript, prompt: 'And another thing' });
    await Bun.sleep(300);
    expect(calls.slice(from).filter((c) => c.path === '/api/v1/session/opened')).toHaveLength(1);
  });

  test('a session whose transcript is not written yet keeps its opening at its first prompt', async () => {
    const m = machine();
    const transcript = join(scratch, `transcript-${n}.jsonl`);
    await m.hook('start', { session_id: 'session-1', transcript_path: transcript, source: 'startup' });
    expect(m.file('opened')).toBeUndefined();
    await helper(m);
    const from = calls.length;
    writeFileSync(transcript, JSON.stringify({ type: 'user', sessionId: 'session-1', timestamp: '2026-03-02T09:30:00.000Z' }) + '\n');
    await m.hook('prompt', { session_id: 'session-1', transcript_path: transcript, prompt: 'Cache the prices' });
    expect((await called('opened', 1, from))[0]!.body).toEqual({ at: '2026-03-02T09:30:00.000Z' });
  });

  test('a long prompt is cut where its text stays whole', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    await helper(m);
    const from = calls.length;
    // The cut falls inside the quote's escape: the half of it goes too.
    await m.hook('prompt', { prompt: `${'a'.repeat(399)}"quoted" and far more` });
    expect(((await called('name', 1, from))[0]!.body as { title: string }).title).toBe('a'.repeat(399));
  });

  test("while a piece of the hand-out is the run's own, the stop says the hub's block and the turn stays the agent's", async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    await helper(m);
    await m.hook('turn');
    await called('turn', 1);
    answer = (c) => (c.path.endsWith('/stop') ? { decision: 'block', reason: 'These pieces are yours now:\n- SW-2' } : {});
    try {
      expect(JSON.parse(await m.hook('stop', { session_id: 'session-1' }))).toEqual({ decision: 'block', reason: 'These pieces are yours now:\n- SW-2' });
      expect(m.file('turn')).toBe('agent');
    } finally {
      answer = () => ({});
    }
  });

  test('a session paused on its own background work is not ending: it says only that it paused, so the hub can wake it', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    await helper(m);
    const from = calls.length;
    await m.hook('stop', { session_id: 'session-1', background_tasks: [{ id: 'b1' }] });
    // Another test's shipper may still send for its own process: only this one's key counts, and its own pulse is not the stop's.
    const key = m.file('key')!;
    expect(calls.slice(from).filter((c) => c.path !== '/api/v1/session/pulse' && JSON.stringify(c.headers).includes(key))).toMatchObject([{ path: '/api/v1/session/turn', body: { turn: 'paused' } }]);
    expect(m.file('turn')).not.toBe('person');
  });

  test('the token vantage login saved speaks for the session on its own hub, with the key beside it so the hub ties the connection', async () => {
    const m = machine({ link: HUB });
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    const from = calls.length;
    await m.hook('turn');
    const [turn] = await called('turn', 1, from);
    expect(turn!.headers).toMatchObject({ authorization: 'Bearer vt_saved', 'x-vantage-run': 'session-1', 'x-vantage-run-key': m.file('key')! });
  });

  test('a key the connection never sent is sent nowhere', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    const from = calls.length;
    await m.hook('turn');
    await m.hook('stop', { session_id: 'session-1' });
    await Bun.sleep(300);
    // Another test's shipper may still send for its own process; nothing goes for this one's key.
    const key = m.file('key')!;
    expect(calls.slice(from).filter((c) => JSON.stringify(c.headers).includes(key))).toEqual([]);
  });

  test('the end ends the run, and a clear in the same process does not', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    await helper(m);
    const from = calls.length;
    await m.hook('end', { session_id: 'session-1', reason: 'clear' });
    await Bun.sleep(300);
    // Another test's shipper may still send for its own process; nothing goes for this one's key.
    const key = m.file('key')!;
    expect(calls.slice(from).filter((c) => JSON.stringify(c.headers).includes(key))).toEqual([]);
    await m.hook('end', { session_id: 'session-1', reason: 'prompt_input_exit' });
    expect(await called('end', 1, from)).toHaveLength(1);
  });

  test('a stop reports what the run spent and how it was paid, totals only', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    await helper(m);
    const transcript = join(scratch, 'transcript.jsonl');
    writeFileSync(transcript, JSON.stringify({ type: 'assistant', timestamp: '2026-12-01T10:01:00.000Z', message: { id: 'm1', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'words that never leave' }], usage: { input_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 500, output_tokens: 50 } } }));
    const from = calls.length;
    await m.hook('spend', { session_id: 'session-1', transcript_path: transcript });
    const [spend] = await called('spend', 1, from);
    expect(spend!.body).toEqual({ usage: [{ model: 'claude-opus-5-5', input: 10, cacheWrite: 500, cacheWrite1h: 0, cacheRead: 1000, output: 50 }], peak: 1510, paid: 'subscription', changed: [] });
    expect(JSON.stringify(spend!.body)).not.toContain('words');
    // A gateway counts what a model reached through a key, a cloud, or the gateway itself was paid.
    const next = calls.length;
    await m.hook('spend', { session_id: 'session-1', transcript_path: transcript }, undefined, { CLAUDE_CODE_USE_FOUNDRY: '1' });
    expect((await called('spend', 1, next))[0]!.body).toMatchObject({ paid: 'tokens' });
  });

  test('a stop tells how often the run changed files in each repository, and the space only where its pointer names this hub; notes and files outside any repository count for nothing', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' });
    await helper(m);
    const { repo, git } = checkout();
    git('remote', 'add', 'origin', 'git@git.example.com:shop/storefront.git');
    writeFileSync(join(repo, 'vantage.yaml'), `hub: ${HUB}/\nworkspace: storefront\n`);
    const other = checkout();
    other.git('remote', 'add', 'origin', 'git@git.example.com:shop/warehouse.git');
    writeFileSync(join(other.repo, 'vantage.yaml'), 'hub: https://elsewhere.example.com\nworkspace: warehouse\n');
    const edits = [join(repo, 'src-a.ts'), join(repo, 'notes.md'), join(other.repo, 'b.ts'), join(scratch, 'loose.ts'), join(repo, 'src-a.ts')];
    const transcript = join(scratch, 'edits.jsonl');
    writeFileSync(transcript, edits.map((file_path, i) => JSON.stringify({ type: 'assistant', timestamp: '2026-12-01T10:01:00.000Z', message: { id: `m${i}`, model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: `t${i}`, name: 'Edit', input: { file_path, old_string: '"type":"tool_use"', new_string: 'x' } }], usage: { input_tokens: 1, output_tokens: 1 } } })).join('\n'));
    const start = calls.length;
    // A commit of code counts as three; one seen by two calls, or of notes alone, adds nothing.
    for (const [id, file] of [['toolu_8', 'c.ts'], ['toolu_9', 'more.md']] as const) {
      const call = shell(id, `cd ${repo} && git commit -qm x`, scratch);
      await m.hook('turn', call);
      writeFileSync(join(repo, file), 'x');
      git('add', '-A');
      git('commit', '-q', '-m', 'x');
      await m.hook('heard', call);
      await called('commits', id === 'toolu_8' ? 1 : 2, start);
    }
    const from = calls.length;
    await m.hook('spend', { session_id: 'session-1', transcript_path: transcript });
    const [spend] = await called('spend', 1, from);
    const changed = (spend!.body as { changed: { repository: string }[] }).changed;
    expect(changed.toSorted((a, b) => a.repository.localeCompare(b.repository))).toEqual([
      { repository: 'git.example.com/shop/storefront', workspace: 'storefront', marks: 5 },
      { repository: 'git.example.com/shop/warehouse', marks: 1 },
    ] as never);
  });
});

describe("a session's beat", () => {
  test('in a checkout the bridge beats, so the first hook starts no loop; from the released zip it does', async () => {
    const checkout = machine();
    await checkout.hook('start', { session_id: 'session-1', source: 'startup' });
    await Bun.sleep(300);
    expect(checkout.file('loop')).toBeUndefined();
    const released = machine();
    await released.hook('start', { session_id: 'session-2', source: 'startup' }, RELEASED);
    for (let i = 0; i < 40 && !released.file('loop'); i++) await Bun.sleep(50);
    expect(released.file('loop')).toMatch(/^\d+$/);
    released.claude.kill();
  });

  test('the loop beats with the seat and the git facts, passes on what the run heard, and ends the run when its process is gone', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' }, RELEASED);
    await helper(m, RELEASED);
    const from = calls.length;
    answer = (c) => (c.path.endsWith('/beat') && !calls.slice(from, -1).some((x) => x.path.endsWith('/beat')) ? { back: [], taken: [], said: 'Ada Example steers you on SW-1: use the "west" cache' } : {});
    try {
      const [first] = await called('beat', 1, from);
      expect(first!.headers).toMatchObject({ 'x-vantage-run': 'session-1', authorization: `Bearer vrk_${m.file('key')!}` });
      expect(first!.body).toMatchObject({ seat: { app: 'claude', session: 'session-1' } });
      for (let i = 0; i < 40 && !m.file('news'); i++) await Bun.sleep(50);
      expect(JSON.parse(await m.hook('heard'))).toEqual({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'Ada Example steers you on SW-1: use the "west" cache\n' } });
      // Heard once.
      expect(await m.hook('heard')).toBe('');
      await called('beat', 2, from);
      m.claude.kill();
      expect(await called('end', 1, from)).toHaveLength(1);
      for (let i = 0; i < 40 && existsSync(m.dir); i++) await Bun.sleep(50);
      expect(existsSync(m.dir)).toBe(false);
    } finally {
      answer = () => ({});
    }
  });

  test('once the session says it is ending, no beat brings its run back, and its state goes with its process', async () => {
    const m = machine();
    await m.hook('start', { session_id: 'session-1', source: 'startup' }, RELEASED);
    await helper(m, RELEASED);
    const from = calls.length;
    await called('beat', 1, from);
    await m.hook('end', { session_id: 'session-1', reason: 'prompt_input_exit' }, RELEASED);
    await called('end', 1, from);
    await Bun.sleep(300);
    const at = calls.length;
    await Bun.sleep(2200);
    expect(calls.slice(at).filter((c) => c.path.endsWith('/beat'))).toEqual([]);
    m.claude.kill();
    for (let i = 0; i < 60 && existsSync(m.dir); i++) await Bun.sleep(50);
    expect(existsSync(m.dir)).toBe(false);
  });
});
