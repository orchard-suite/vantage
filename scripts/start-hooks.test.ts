/**
 * The session-start hooks against a real hub, on a laptop with nothing
 * installed (VAN-3167): only a shell and its standard tools on the PATH, no
 * saved token, signed in through the session's own connection, so the
 * hooks speak with the run key that connection registered. The stack and
 * the person's own words (VAN-5081), and the standard that binds a
 * repository (VAN-5007).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bare, type TestApp } from '../packages/hub/src/testing.ts';
import { person, laptop, type Agent } from '../packages/hub/src/mcp/testing.ts';
import { createAgent } from '../packages/hub/src/auth/agents.ts';
import { createToken } from '../packages/hub/src/auth/tokens.ts';
import { personDays } from '../packages/hub/src/money/days.ts';

const SCRIPTS = import.meta.dir;
const PLAIN = '/usr/bin:/bin';
const TREE = `source: hub
profile: [description, mission]
scopes:
  - id: acme
    name: Acme
    kind: organization
  - id: payments
    name: Payments
    kind: department
    parent: acme
  - id: checkout
    name: Checkout
    kind: team
    parent: payments
    steward: lead@example.com
workspaces:
  beacon: checkout
`;
const RECORD = `---
title: Orders go through one API
status: accepted
category: 1
decided: 2026-11-01
deciders: [maintainers@example.com]
said: [Decide it as written.]
position:
  line: Only the Shop API writes orders.
  binding: must
  binds: [systems]
---

## Context

Why.

## Decision

What.

## Consequences

What follows.
`;
const INIT = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'claude-code', version: '2.1.0' } } });

const scratch = mkdtempSync(join(tmpdir(), 'vantage-start-'));
let t: TestApp;
let me: Awaited<ReturnType<TestApp['bearer']>>;
let org = '';
let admin: Agent;
let token = '';
let up = true;
const hub = Bun.serve({
  port: 0,
  async fetch(req) {
    if (!up) return new Response('', { status: 503 });
    const url = new URL(req.url);
    return t.app.request(url.pathname + url.search, { method: req.method, headers: req.headers, body: req.method === 'GET' ? null : await req.arrayBuffer() });
  },
});
const HUB = `http://localhost:${hub.port}`;
const sleepers: Bun.Subprocess[] = [];

beforeAll(async () => {
  t = await bare();
  const ada = await t.bearer('ada', { admin: true });
  me = ada;
  org = ada.principal.orgId;
  admin = await person(t, ada.headers);
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  token = (await createToken(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, kind: 'personal', name: 'claude-code', agentId: agent.id })).plaintext;
  await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Beacon' } });
  await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: 'beacon', prefix: 'BEA', name: 'Beacon decisions' } });
  await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
  await admin.call('vantage_write', { writes: [{ address: 'BEA', text: RECORD }] });
}, 30_000);
afterAll(async () => {
  void hub.stop(true);
  for (const s of sleepers) s.kill();
  await t.ctx.db.close();
  rmSync(scratch, { recursive: true, force: true });
});

let n = 0;
/** A laptop with nothing installed and one Claude process, whose connection to the hub has signed in and registered its run key. */
async function session(more: Record<string, string> = {}, opts: { readonly connect?: boolean } = {}) {
  const home = join(scratch, `home-${n++}`);
  mkdirSync(home, { recursive: true });
  const claude = Bun.spawn(['sleep', '120']);
  sleepers.push(claude);
  const run = `session-${n}`;
  const env = { PATH: PLAIN, HOME: home, XDG_STATE_HOME: join(home, 'state'), XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'), CLAUDE_PID: String(claude.pid), CLAUDE_PROJECT_DIR: home, ...more };
  const sh = async (script: string, input?: string, extra: Record<string, string> = {}): Promise<string> => {
    const p = Bun.spawn(['sh', join(SCRIPTS, script.split(' ')[0]!), ...script.split(' ').slice(1)], { env: { ...env, ...extra }, stdin: input === undefined ? 'ignore' : new TextEncoder().encode(input), stdout: 'pipe', stderr: 'ignore' });
    const out = await new Response(p.stdout).text();
    await p.exited;
    return out;
  };
  // Claude Code asks the headers helper, then opens the connection with them.
  const headers = JSON.parse(await sh('mcp-headers.sh', undefined, { CLAUDE_CODE_MCP_SERVER_URL: `${HUB}/mcp` })) as Record<string, string>;
  const connect = async () => {
    const signed = await t.app.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}`, ...headers }, body: INIT });
    expect(signed.status).toBe(200);
  };
  if (opts.connect !== false) await connect();
  const start = (script: string, extra: Record<string, string> = {}, source = 'startup') => sh(script, JSON.stringify({ session_id: run, hook_event_name: 'SessionStart', source }), extra);
  /** What a hook adds to the context as an event of the session's reaches it. */
  const adds = async (script: string, event: object, extra: Record<string, string> = {}): Promise<string> => {
    const out = await sh(script, JSON.stringify({ session_id: run, ...event }), extra);
    return out ? (JSON.parse(out) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext : '';
  };
  // What the session's own hooks send as they report: its run key and its run.
  const beat = () => t.app.request('/api/v1/session/beat', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer vrk_${headers['x-vantage-run-key']}`, 'x-vantage-run': run }, body: '{}' });
  return { home, run, start, adds, connect, beat, memory: join(home, '.claude', 'CLAUDE.md') };
}

describe('the stack, with nothing installed', () => {
  test("the person's own words come in once, and the file is the hub's whole, read-only, from then on", async () => {
    const s = await session();
    mkdirSync(join(s.home, '.claude'), { recursive: true });
    writeFileSync(s.memory, '# My rules\n\nAnswer in French.\n\n<!-- vantage stack from https://old.example.com: written by the Vantage plugin at each session start; edit it in the hub -->\nOld copy.\n<!-- end of the vantage stack from https://old.example.com -->\n');
    const said = await s.start('stack-check.sh');
    expect(said).toContain(`Your instructions from ${HUB} for work in no space: version `);
    expect(said).toContain(`they are in ${s.memory}.`);
    const standing = (await t.json('/api/v1/me/standing', { headers: me.headers })).body as { text: string };
    expect(standing.text).toBe('# My rules\n\nAnswer in French.');
    const file = readFileSync(s.memory, 'utf8');
    expect(file).toStartWith(`<!-- Written whole by the Vantage plugin from ${HUB} at each session start.`);
    expect(file).toContain('Answer in French.');
    expect(file).not.toContain('Old copy.');
    expect(statSync(s.memory).mode & 0o222).toBe(0);
    // The next session writes it again, read-only as it is, and brings nothing in.
    const again = await s.start('stack-check.sh');
    expect(again).not.toContain('changed since');
    expect(readFileSync(s.memory, 'utf8')).toBe(file);
    const audits = (await t.ctx.db.query<{ n: string }>("select count(*)::text as n from audit where what = 'me.standing.import'"))[0]!.n;
    expect(audits).toBe('1');
  });

  test("the machine's facts go on top and are never brought in as the person's words", async () => {
    const s = await session();
    const into = join(s.home, 'toolkit', 'AGENTS.md');
    const facts = join(s.home, 'machine.md');
    writeFileSync(facts, '\n- This machine is laptop-1.\n\n');
    mkdirSync(join(s.home, 'toolkit'), { recursive: true });
    writeFileSync(into, '- This machine is laptop-1.\n');
    await s.start('stack-check.sh', { VANTAGE_STACK_INTO: into, VANTAGE_MACHINE_FACTS: facts });
    const file = readFileSync(into, 'utf8');
    expect(file.split('\n').slice(0, 3)).toEqual([expect.stringContaining('Written whole by the Vantage plugin'), '', '- This machine is laptop-1.']);
    expect(((await t.json('/api/v1/me/standing', { headers: me.headers })).body as { text: string }).text).not.toContain('laptop-1');
  });

  test("a hook that starts before the session's connection signs in waits for it, and hears its stack", async () => {
    const s = await session({}, { connect: false });
    const said = s.start('stack-check.sh');
    await Bun.sleep(1500);
    await s.connect();
    expect(await said).toContain(`Your instructions from ${HUB} for work in no space: version `);
  });

  test('a hub that does not answer leaves the copy, and the session hears how old it is', async () => {
    const s = await session();
    await s.start('stack-check.sh');
    up = false;
    try {
      const said = await s.start('stack-check.sh');
      expect(said).toMatch(new RegExp(`^Your instructions from ${HUB} could not be read \\(HTTP 503\\): they are this machine's copy, from just now, in ${s.memory}\\.\\n$`));
    } finally {
      up = true;
    }
  });
});

describe('where the work is', () => {
  const SHOP = 'Call orders tickets.';
  const estate = join(scratch, 'where.yaml');
  const spaces = { VANTAGE_REPOS_CONFIG: estate };
  /** A clone of one of the estate's repositories. */
  const clone = (home: string, name: string, files: Record<string, string> = {}): string => {
    const dir = join(home, name);
    mkdirSync(dir);
    Bun.spawnSync(['git', 'init', '-q', dir]);
    Bun.spawnSync(['git', '-C', dir, 'remote', 'add', 'origin', `git@github.com:acme/${name}.git`]);
    for (const [path, text] of Object.entries({ 'vantage.yaml': `document: ${name}\n`, ...files })) writeFileSync(join(dir, path), text);
    return dir;
  };
  const read = (path: string, more: object = {}) => ({ ...more, hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: path }, tool_response: { file: { content: 'cd /elsewhere' } } });
  beforeAll(async () => {
    writeFileSync(estate, `- match: github.com/acme/orders\n  hub: ${HUB}\n  workspace: shop\n- match: github.com/acme/ledger\n  hub: ${HUB}\n  workspace: billing\n`);
    for (const slug of ['shop', 'billing']) await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: slug, slug } });
    // As long as a layer may be: more than one hook may hand over.
    await admin.call('vantage_write', { writes: [{ address: 'instructions/shop', text: SHOP }, { address: 'instructions/billing', text: `Round to cents.\n\n${'Keep each entry as it was posted.\n'.repeat(400)}` }] });
  });

  test('is said as a session opens there, held through a resume, and said again after a compaction', async () => {
    const s = await session(spaces);
    const at = { CLAUDE_PROJECT_DIR: clone(s.home, 'orders') };
    const opened = await s.start('stack-check.sh', at);
    expect(opened.split(SHOP)).toHaveLength(2);
    expect(opened).toContain(`for work in shop: version `);
    // Only where it works: who the person is, the memory file holds.
    expect(opened).not.toContain('<person-instructions');
    expect(readFileSync(s.memory, 'utf8')).not.toContain(SHOP);
    expect(await s.start('stack-check.sh', at, 'resume')).not.toContain(SHOP);
    expect(await s.start('stack-check.sh', at, 'compact')).toContain(SHOP);
  }, 20_000);

  test('is said as a chat opened in a space on the hub starts on its person\'s machine, by its app\'s thread, and never for another\'s', async () => {
    /** A chat somebody opened in a space, which their machine runs in this thread. */
    const chat = async (who: typeof me, thread: string): Promise<void> => {
      await t.ctx.db.query(
        `insert into sprout_conversations (id, org_id, user_id, model, host, in_space)
         select $1, org_id, $2, 'opus', 'studio', id from workspaces where slug = 'shop'`,
        [`cnv_${thread}`, who.principal.userId],
      );
      await t.ctx.db.query("insert into sprout_hosted (conversation_id, state, session) values ($1, 'open', $2)", [`cnv_${thread}`, thread]);
    };
    await chat(me, 'thread-shop');
    await chat(await t.bearer('bob', { admin: true }), 'thread-bob');
    // The app starts its agent from no other agent's shell, unlike a test an agent runs.
    const alone = Number(Bun.spawnSync(['sh', '-c', 'sleep 120 >/dev/null 2>&1 & echo $!']).stdout.toString());
    try {
      const s = await session({ T3CODE_THREAD_ID: 'thread-shop', CLAUDE_PID: String(alone) });
      const opened = await s.start('stack-check.sh');
      expect(opened.split(SHOP)).toHaveLength(2);
      expect(opened).toContain('for work in shop: version ');
      expect(await s.start('stack-check.sh', {}, 'resume')).not.toContain(SHOP);
      expect(await s.start('stack-check.sh', { T3CODE_THREAD_ID: 'thread-bob' }, 'compact')).not.toContain(SHOP);
      expect(await s.start('stack-check.sh', {}, 'compact')).toContain(SHOP);
    } finally {
      process.kill(alone);
    }
  }, 20_000);

  test("is never said to a builder on its person's machine, which was sent its whole stack with its start, and which the hub knows to hold that space's", async () => {
    const shop = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'"))[0]!.id;
    await t.ctx.db.query("insert into sprout_hosts (org_id, user_id, machine, can) values ($1, $2, 'workshop', '{stack}') on conflict do nothing", [me.principal.orgId, me.principal.userId]);
    await t.ctx.db.query("insert into sprout_conversations (id, org_id, user_id, model, host, in_space, works) values ('cnv_built', $1, $2, 'opus', 'workshop', $3, 'start')", [me.principal.orgId, me.principal.userId, shop]);
    await t.ctx.db.query("insert into sprout_hosted (conversation_id, state, session) values ('cnv_built', 'open', 'thread-built')");
    const alone = Number(Bun.spawnSync(['sh', '-c', 'sleep 120 >/dev/null 2>&1 & echo $!']).stdout.toString());
    try {
      const s = await session({ T3CODE_THREAD_ID: 'thread-built', CLAUDE_PID: String(alone) });
      expect((await s.start('stack-check.sh')).trim()).toBe('');
      expect((await s.start('stack-check.sh', {}, 'compact')).trim()).toBe('');
      expect(await t.ctx.db.query('select stays from run_layers where run = $1', [s.run])).toEqual([{ stays: true }]);
    } finally {
      process.kill(alone);
    }
  }, 20_000);

  test('needs no vantage.yaml where the estate maps the repository, and stays away from one that declined', async () => {
    const s = await session(spaces);
    const orders = clone(s.home, 'orders');
    rmSync(join(orders, 'vantage.yaml'));
    expect(await s.start('stack-check.sh', { CLAUDE_PROJECT_DIR: orders })).toContain(SHOP);
    writeFileSync(join(orders, 'vantage.yaml'), 'vantage: false\n');
    expect(await s.start('stack-check.sh', { CLAUDE_PROJECT_DIR: orders })).not.toContain(SHOP);
  }, 20_000);

  test('arrives once as the work enters a repository of another space, and again after a compaction', async () => {
    const s = await session(spaces);
    const orders = clone(s.home, 'orders', { 'AGENTS.md': '' });
    expect(await s.start('stack-check.sh')).not.toContain(SHOP);
    const first = await s.adds('repo-enter.sh', read(join(orders, 'AGENTS.md')));
    expect(first).toContain('in the space shop.');
    expect(first.split(SHOP)).toHaveLength(2);
    expect(await s.adds('repo-enter.sh', read(join(orders, 'vantage.yaml')))).toBe('');
    await s.start('stack-check.sh', {}, 'compact');
    // The next touch may be a shell command that moves there.
    const again = await s.adds('repo-enter.sh', { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: `cd ${orders} && git status` }, cwd: s.home });
    expect(again.split(SHOP)).toHaveLength(2);
    expect(await s.adds('repo-enter.sh', read(join(orders, 'AGENTS.md')))).toBe('');
  }, 20_000);

  test('longer than one hook may say, it is a file the session is told to read whole', async () => {
    const s = await session(spaces);
    await s.start('stack-check.sh');
    const said = await s.adds('repo-enter.sh', read(join(clone(s.home, 'ledger'), 'vantage.yaml')));
    expect(said.length).toBeLessThan(10_000);
    const file = said.match(/Read (\S+) now, whole/)![1]!;
    expect(readFileSync(file, 'utf8')).toContain('Round to cents.');
    expect(readFileSync(file, 'utf8').length).toBeGreaterThan(13_000);
  }, 20_000);

  test('a hub that does not answer leaves the copy an earlier session made, with its age', async () => {
    const s = await session(spaces);
    const orders = clone(s.home, 'orders');
    await s.start('stack-check.sh', { CLAUDE_PROJECT_DIR: orders });
    up = false;
    try {
      const said = await s.adds('repo-enter.sh', read(join(orders, 'vantage.yaml')));
      expect(said).toContain(SHOP);
      expect(said).toContain("Those are this machine's copy, from just now");
    } finally {
      up = true;
    }
  }, 20_000);

  test('a subagent is handed it as it starts, hears another space for itself, and its session hears that one after it', async () => {
    const s = await session(spaces);
    const [orders, ledger] = [clone(s.home, 'orders'), clone(s.home, 'ledger')];
    const at = { CLAUDE_PROJECT_DIR: orders };
    await s.start('stack-check.sh', at);
    const general = await s.adds('subagent.sh start', { hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'general-purpose' }, at);
    expect(general).toContain(SHOP);
    expect(general).not.toContain(s.memory);
    // Explore and Plan load no user file, so they are told where it is.
    const explore = await s.adds('subagent.sh start', { hook_event_name: 'SubagentStart', agent_id: 'a2', agent_type: 'Explore' }, at);
    expect(explore).toContain(SHOP);
    expect(explore).toContain(`are in ${s.memory}`);
    const its = { agent_id: 'a1', agent_type: 'general-purpose' };
    expect(await s.adds('repo-enter.sh', read(join(ledger, 'vantage.yaml'), its), at)).toContain('in the space billing.');
    expect(await s.adds('repo-enter.sh', read(join(ledger, 'vantage.yaml'), its), at)).toBe('');
    expect(await s.adds('subagent.sh stop', { hook_event_name: 'SubagentStop', ...its }, at)).toBe('');
    expect(await s.adds('repo-enter.sh', read(join(ledger, 'vantage.yaml')), at)).toContain('in the space billing.');
  }, 20_000);

  test('a session handed its whole stack as it opened hears and writes nothing, and a compaction still clears what it heard since', async () => {
    const s = await session(spaces);
    const at = { CLAUDE_PROJECT_DIR: clone(s.home, 'orders'), VANTAGE_STACK_HANDED: HUB };
    expect(await s.start('stack-check.sh', at)).toBe('');
    expect(existsSync(s.memory)).toBe(false);
    const ledger = clone(s.home, 'ledger');
    expect(await s.adds('repo-enter.sh', read(join(ledger, 'vantage.yaml')), at)).toContain('in the space billing.');
    expect(await s.start('stack-check.sh', at, 'compact')).toBe('');
    expect(await s.adds('repo-enter.sh', read(join(ledger, 'vantage.yaml')), at)).toContain('in the space billing.');
  }, 20_000);
});

describe('the file the runtime loads in every folder', () => {
  const into = (home: string) => join(home, 'toolkit', 'AGENTS.md');
  const at = (home: string) => ({ VANTAGE_STACK_INTO: into(home), VANTAGE_MACHINE_FACTS: join(home, 'machine.md') });

  test('is warned about when it is missing or another file, and not when it is a link to what the plugin writes', async () => {
    const s = await session();
    writeFileSync(join(s.home, 'machine.md'), '- This machine is laptop-1.\n');
    expect(await s.start('stack-check.sh', at(s.home))).toContain(`${s.memory}, the one file Claude Code loads in every folder and hands to subagents, is not there.`);
    mkdirSync(join(s.home, '.claude'), { recursive: true });
    writeFileSync(s.memory, '# Other rules\n');
    const other = await s.start('stack-check.sh', at(s.home));
    expect(other).toContain('is another file.');
    expect(other).toContain(`ln -sf ${into(s.home)} ${s.memory}`);
    rmSync(s.memory);
    symlinkSync(into(s.home), s.memory);
    expect(await s.start('stack-check.sh', at(s.home))).not.toContain('Warning');
  }, 20_000);
});

describe('a session its instructions never reached', () => {
  test('counts on its person\'s day; one whose stack hook ran does not', async () => {
    const asked = await session();
    expect((await asked.beat()).status).toBe(200);
    await asked.start('stack-check.sh');
    const never = await session();
    expect((await never.beat()).status).toBe(200);
    const runs = await t.ctx.db.query<{ id: string; stacked: boolean }>('select id, stacked from runs where id = any($1::text[]) order by id', [[asked.run, never.run]]);
    expect(runs).toEqual([{ id: asked.run, stacked: true }, { id: never.run, stacked: false }].sort((a, b) => a.id.localeCompare(b.id)));
    const now = new Date();
    const days = await personDays(t.ctx.db, org, new Date(now.getTime() - 86_400_000), new Date(now.getTime() + 60_000), 'UTC');
    expect(days.reduce((s, d) => s + d.unstacked, 0)).toBe(1);
  }, 30_000);
});

describe('the standard, with nothing installed', () => {
  test('the copy and its manifest are written, the line names it, a laptop whose hub is gone reads its age, and a new binding keeps one copy', async () => {
    const estate = join(scratch, 'estate.yaml');
    writeFileSync(estate, `- match: github.com/acme/*\n  hub: ${HUB}\n  workspace: beacon\n`);
    const s = await session({ VANTAGE_REPOS_CONFIG: estate });
    const repo = join(s.home, 'shop');
    mkdirSync(repo);
    Bun.spawnSync(['git', 'init', '-q', repo]);
    Bun.spawnSync(['git', '-C', repo, 'remote', 'add', 'origin', 'git@github.com:acme/shop.git']);
    writeFileSync(join(repo, 'vantage.yaml'), 'document: shop\n');
    const copies = join(s.home, 'cache', 'vantage', 'standards', `localhost-${hub.port}`, 'beacon');
    const path = join(copies, 'standard', 'checkout.md');
    const line = (await s.start('standard-check.sh', { CLAUDE_PROJECT_DIR: repo })).trim();
    expect(line).toMatch(new RegExp(`^Vantage: 1 line of standard/checkout \\(edition 1\\) binds this repository; the copy is ${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\. Before a write, a plan, or a recommendation, vantage_read standard/checkout with held \\{ "standard/checkout": "1:[0-9a-f]{12}" \\}\\.$`));
    expect(readFileSync(path, 'utf8')).toMatch(/\nheld: "1:[0-9a-f]{12}"\nfetched: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z\n---\n/);
    // The local tools read the copy by its manifest, as a checkout's.
    const was = process.env['XDG_CACHE_HOME'];
    process.env['XDG_CACHE_HOME'] = join(s.home, 'cache');
    try {
      const gone = await laptop(undefined, { url: HUB, token });
      expect(await gone.call('vantage_read', { addresses: ['standard/checkout'], held: { 'standard/checkout': '1:000000000000' } })).toMatch(/your copy of standard\/checkout at \S+checkout\.md was fetched (just now|.* ago) and holds 1:[0-9a-f]{12}; it is not confirmed current/);
    } finally {
      if (was === undefined) delete process.env['XDG_CACHE_HOME'];
      else process.env['XDG_CACHE_HOME'] = was;
    }
    up = false;
    try {
      expect((await s.start('standard-check.sh', { CLAUDE_PROJECT_DIR: repo })).trim()).toBe(
        `Vantage: the hub at ${HUB} did not answer (HTTP 503), so the copy of standard/checkout at ${path} is not confirmed current: it was fetched just now (edition 1, 1 line). Read it as stale, and check it with vantage_read held { "standard/checkout": "${readFileSync(path, 'utf8').match(/held: "([^"]+)"/)![1]}" } before a write, a plan, or a recommendation.`,
      );
    } finally {
      up = true;
    }
    await admin.call('vantage_patch', { edits: [{ address: 'scopes', old: '  beacon: checkout', new: '  beacon: payments' }] });
    expect(await s.start('standard-check.sh', { CLAUDE_PROJECT_DIR: repo })).toContain('of standard/payments (edition');
    expect(existsSync(path)).toBe(false);
    expect(existsSync(join(copies, 'standard', 'payments.md'))).toBe(true);
  });
});
