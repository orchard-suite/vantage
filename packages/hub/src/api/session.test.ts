/** A session reports its own run, with a token or with the key it registered (VAN-3167). */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { put } from '../tracking/write.ts';
import { claim } from '../tracking/work.ts';
import type { Principal } from '../auth/principal.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const KEY = 'k'.repeat(43);
const INIT = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'claude-code', version: '2.1.0' } } });
const MCP = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  const { plaintext } = await createToken(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, kind: 'personal', name: 'claude-code', agentId: agent.id });
  const signed = { authorization: `Bearer ${plaintext}` };
  const run = (id: string): Principal => ({ ...me.principal, agent: { id: agent.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: id });
  /** The session's connection starts: signed in, with its run and its key. */
  const connect = (id: string, key: string, headers: Record<string, string> = signed) => t.app.request('/mcp', { method: 'POST', headers: { ...MCP, ...headers, 'x-vantage-run': id, 'x-vantage-run-key': key }, body: INIT });
  /** A hook's call: the run, and its key as the bearer, so a front door lets it through as it does a token. */
  const hook = (path: string, id: string, key: string, body: unknown = {}) => t.json(`/api/v1/session/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-vantage-run': id, authorization: `Bearer vrk_${key}` }, body: JSON.stringify(body) });
  const row = async (id: string) => (await t.ctx.db.query<{ beats: boolean; ended: string | null; turn: string | null; title: string | null; key_hash: string | null; seat: unknown; facts: unknown }>('select beats, ended, turn, title, key_hash, seat, facts from runs where id = $1', [id]))[0];
  /** Another person's agent, signed in. */
  const them = await t.bearer('viewer');
  const theirs = await createAgent(t.ctx.db, { orgId: them.principal.orgId, userId: them.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-2' });
  const other = { authorization: `Bearer ${(await createToken(t.ctx.db, { orgId: them.principal.orgId, userId: them.principal.userId, kind: 'personal', name: 'claude-code', agentId: theirs.id })).plaintext}` };
  return { t, me, agent, signed, run, connect, hook, row, other };
}

describe('a session reports its own run', () => {
  test('a connection that sends its run and a key registers the key, kept as a hash, and names the connection by the run', async () => {
    const { connect, row } = await seeded();
    const res = await connect('session-1', KEY);
    expect(res.status).toBe(200);
    expect(res.headers.get('mcp-session-id')).toBe('session-1');
    const kept = await row('session-1');
    expect(kept?.key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(kept?.key_hash).not.toContain(KEY);
    // The row a key makes does not beat: a session whose loop never starts keeps the timer.
    expect(kept?.beats).toBe(false);
  });

  test('the key beats, sets the turn, names, and ends its run, with no token', async () => {
    const { connect, hook, row } = await seeded();
    await connect('session-1', KEY);
    const beat = await hook('beat', 'session-1', KEY, { seat: { machine: 'laptop-1', app: 'claude', session: 'session-1', dir: '/home/ada/shop' }, facts: { repository: 'github.com/example/shop', branch: 'main', commit: 'abc1234', uncommitted: 2 } });
    expect(beat.status).toBe(200);
    expect(beat.body).toEqual({ back: [], taken: [] });
    expect((await hook('turn', 'session-1', KEY, { turn: 'agent' })).body).toEqual({ turn: 'agent' });
    // A harness's note about the message is never the name (VAN-3169): alone it names nothing, and before the task it is skipped.
    expect((await hook('name', 'session-1', KEY, { title: '[Sent by a tool, not typed in this chat.]\n' })).body).toEqual({ title: null });
    expect((await hook('name', 'session-1', KEY, { title: '[Sent by a tool, not typed in this chat.]\n\n  Cache the prices   for the shop\nand then the rest' })).body).toEqual({ title: 'Cache the prices for the shop' });
    // The first name holds.
    expect((await hook('name', 'session-1', KEY, { title: 'Something else' })).body).toEqual({ title: 'Cache the prices for the shop' });
    expect(await row('session-1')).toMatchObject({ beats: true, ended: null, turn: 'agent', title: 'Cache the prices for the shop', seat: { machine: 'laptop-1', dir: '/home/ada/shop' }, facts: { branch: 'main' } });
    expect((await hook('stop', 'session-1', KEY)).body).toEqual({});
    expect((await row('session-1'))?.turn).toBe('person');
    expect((await hook('end', 'session-1', KEY)).body).toEqual({ released: [] });
    expect((await row('session-1'))?.ended).toBe('exited');
  });

  test('the key reports the commits its session made, kept once each, and a sha that is not one is refused', async () => {
    const { t, connect, hook } = await seeded();
    await connect('session-1', KEY);
    await hook('beat', 'session-1', KEY);
    expect((await hook('commits', 'session-1', KEY, { shas: ['3deddf15d', '3DEDDF15D'] })).body).toEqual({ kept: 1 });
    expect((await hook('commits', 'session-1', KEY, { shas: ['3deddf15d'] })).status).toBe(200);
    expect((await t.ctx.db.query<{ run_id: string; sha: string }>('select run_id, sha from run_commits')).map((r) => [r.run_id, r.sha])).toEqual([['session-1', '3deddf15d']]);
    expect((await hook('commits', 'session-1', KEY, { shas: ['main'] })).status).toBe(400);
  });

  test('a stop while a piece of the hand-out is the run\'s own answers the hook\'s block', async () => {
    const { t, me, run, connect, hook } = await seeded();
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) });
    for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'me', delegate: true }, `p${i}`);
    await connect('session-1', KEY);
    await hook('beat', 'session-1', KEY);
    await claim(t.ctx, run('session-1'), 'AUTH-1', undefined, 'c1', { words: 'Do both', items: ['AUTH-1', 'AUTH-2'] });
    const stop = await hook('stop', 'session-1', KEY);
    expect(stop.body['decision']).toBe('block');
    expect(String(stop.body['reason'])).toContain('AUTH-2');
  });

  test('a wrong key, a key for another run, and no key are refused, and a key opens no other route', async () => {
    const { t, connect, hook } = await seeded();
    await connect('session-1', KEY);
    await connect('session-2', 'j'.repeat(43));
    expect((await hook('beat', 'session-1', 'x'.repeat(43))).status).toBe(401);
    expect((await hook('beat', 'session-1', 'j'.repeat(43))).status).toBe(401);
    expect((await t.json('/api/v1/session/beat', { method: 'POST', headers: { 'content-type': 'application/json', 'x-vantage-run': 'session-1' }, body: '{}' })).status).toBe(401);
    // The key opens nothing else, as a bearer or in its own header.
    for (const key of [{ 'x-vantage-run': 'session-1', authorization: `Bearer vrk_${KEY}` }, { 'x-vantage-run': 'session-1', 'x-vantage-run-key': KEY }]) {
      expect((await t.json('/api/v1/workspaces', { headers: key })).status).toBe(401);
      expect((await t.json('/api/v1/runs/session-1', { headers: key })).status).toBe(401);
      expect((await t.json('/api/v1/runs/beat', { method: 'POST', headers: { ...key, 'content-type': 'application/json' }, body: '{}' })).status).toBe(401);
      expect((await t.app.request('/mcp', { method: 'POST', headers: { ...MCP, ...key }, body: INIT })).status).toBe(401);
    }
    // A session whose plugin sends the key in its own header is heard too.
    expect((await t.json('/api/v1/session/beat', { method: 'POST', headers: { 'content-type': 'application/json', 'x-vantage-run': 'session-1', 'x-vantage-run-key': KEY }, body: '{}' })).status).toBe(200);
    // A bearer that only looks like a key is no key and no token.
    expect((await t.json('/api/v1/session/beat', { method: 'POST', headers: { 'content-type': 'application/json', 'x-vantage-run': 'session-1', authorization: 'Bearer vrk_short' }, body: '{}' })).status).toBe(401);
  });

  test('another person cannot take a run: their key for its id is not kept', async () => {
    const { t, connect, hook, row } = await seeded();
    await connect('session-1', KEY);
    const before = (await row('session-1'))?.key_hash;
    const other = await t.bearer('viewer');
    const theirs = await createAgent(t.ctx.db, { orgId: other.principal.orgId, userId: other.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-2' });
    const { plaintext } = await createToken(t.ctx.db, { orgId: other.principal.orgId, userId: other.principal.userId, kind: 'personal', name: 'claude-code', agentId: theirs.id });
    const stolen = 's'.repeat(43);
    expect((await connect('session-1', stolen, { authorization: `Bearer ${plaintext}` })).status).toBe(200);
    expect((await row('session-1'))?.key_hash).toBe(before);
    expect((await hook('end', 'session-1', stolen)).status).toBe(401);
  });

  test('a session says when it opened: its start moves back, never forward, and work from before the hub heard of it can be filed', async () => {
    const { t, me, run, connect, hook, other } = await seeded();
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) });
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me', delegate: true }, 'p0');
    await connect('session-1', KEY);
    await hook('beat', 'session-1', KEY);
    const started = async () => (await t.ctx.db.query<{ started_at: Date }>('select started_at from runs where id = $1', ['session-1']))[0]!.started_at.toISOString();
    const heard = await started();
    const yesterday = new Date(Date.parse(heard) - 86_400_000).toISOString();
    const worked = new Date(Date.parse(heard) - 3_600_000).toISOString();
    // The hub first heard of the session today, so work from before that is no part of it yet.
    await expect(claim(t.ctx, run('session-1'), 'AUTH-1', undefined, 'c0', undefined, undefined, worked)).rejects.toThrow("no earlier than your session's start");
    expect((await hook('opened', 'session-1', KEY, { at: yesterday })).body).toEqual({ started: yesterday });
    // Never forward, and never from a clock ahead of the hub's.
    expect((await hook('opened', 'session-1', KEY, { at: heard })).body).toEqual({ started: yesterday });
    expect((await hook('opened', 'session-1', KEY, { at: new Date(Date.now() + 3_600_000).toISOString() })).status).toBe(400);
    expect((await hook('opened', 'session-1', KEY, { at: 'yesterday' })).status).toBe(400);
    // Another person's word moves nothing.
    expect((await t.json('/api/v1/session/opened', { method: 'POST', headers: { ...other, 'content-type': 'application/json', 'x-vantage-run': 'session-1' }, body: JSON.stringify({ at: new Date(Date.parse(yesterday) - 86_400_000).toISOString() }) })).body).toEqual({ started: null });
    expect(await started()).toBe(yesterday);
    await claim(t.ctx, run('session-1'), 'AUTH-1', undefined, 'c1', undefined, undefined, worked);
    expect((await t.ctx.db.query<{ began: string }>("select data ->> 'began' as began from item_events where type = 'claimed'"))[0]?.began).toBe(worked);
  });

  test('a connection that starts before its session names a run is that session\'s run from the session\'s first report on', async () => {
    const { t, me, signed, hook, row } = await seeded();
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) });
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me', delegate: true }, 'p0');
    // The helper ran before the session's first hook: the connection sends the key and no run.
    const started = await t.app.request('/mcp', { method: 'POST', headers: { ...MCP, ...signed, 'x-vantage-run-key': KEY }, body: INIT });
    const name = started.headers.get('mcp-session-id')!;
    expect(name).toMatch(/^mcp:/);
    expect((await row(name))?.key_hash).toMatch(/^[0-9a-f]{64}$/);
    // Every later call on that connection sends the same headers: the key, and the name the hub gave it.
    const tool = { ...signed, 'content-type': 'application/json', 'x-vantage-run-key': KEY, 'mcp-session-id': name };
    const claimed = async () => (await t.ctx.db.query<{ run: string }>("select run from item_events where type = 'claimed' order by position desc limit 1"))[0]?.run;
    // The session's first report names its run and speaks with that key: the key moves to the run, and the connection's own row goes.
    expect((await hook('beat', 'session-1', KEY)).status).toBe(200);
    expect((await row('session-1'))?.key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await row(name)).toBeUndefined();
    expect((await t.json('/api/v1/items/AUTH-1/hold', { method: 'POST', headers: { ...tool, 'idempotency-key': 'c1' }, body: JSON.stringify({ claim: true }) })).status).toBe(200);
    expect(await claimed()).toBe('session-1');
    // The run that holds the claim is the one its tools write as.
    expect((await t.json('/api/v1/items/AUTH-1/notes', { method: 'POST', headers: { ...tool, 'idempotency-key': 'n1' }, body: JSON.stringify({ text: 'The cache reads through.' }) })).status).toBe(200);
    // A connection made again with the key alone is named by the session's run.
    expect((await t.app.request('/mcp', { method: 'POST', headers: { ...MCP, ...signed, 'x-vantage-run-key': KEY }, body: INIT })).headers.get('mcp-session-id')).toBe('session-1');
  });

  test('a key ties only its own person\'s connection to a run, and a saved token ties it the same way', async () => {
    const { t, signed, other, row } = await seeded();
    const theirs = 't'.repeat(43);
    const mine = 'm'.repeat(43);
    const conn = async (headers: Record<string, string>, key: string) => (await t.app.request('/mcp', { method: 'POST', headers: { ...MCP, ...headers, 'x-vantage-run-key': key }, body: INIT })).headers.get('mcp-session-id')!;
    const report = (headers: Record<string, string>, run: string, key: string) => t.json('/api/v1/session/beat', { method: 'POST', headers: { ...headers, 'content-type': 'application/json', 'x-vantage-run': run, 'x-vantage-run-key': key }, body: '{}' });
    const theirConn = await conn(other, theirs);
    // My token's report with their key moves nothing of theirs: the key is kept on my run as my own.
    expect((await report(signed, 'session-1', theirs)).status).toBe(200);
    expect((await row(theirConn))?.key_hash).toMatch(/^[0-9a-f]{64}$/);
    // My connection came first with my key; my token's report names the run and carries the key beside it.
    const myConn = await conn(signed, mine);
    expect((await report(signed, 'session-2', mine)).status).toBe(200);
    expect(await row(myConn)).toBeUndefined();
    expect((await t.json('/api/v1/session/turn', { method: 'POST', headers: { ...signed, 'content-type': 'application/json', 'x-vantage-run-key': mine }, body: JSON.stringify({ turn: 'agent' }) })).body).toEqual({ turn: 'agent' });
    expect((await row('session-2'))?.turn).toBe('agent');
    // A key no connection sent, with no token, opens nothing.
    expect((await t.json('/api/v1/session/beat', { method: 'POST', headers: { 'content-type': 'application/json', 'x-vantage-run': 'session-3', authorization: `Bearer vrk_${'n'.repeat(43)}` }, body: '{}' })).status).toBe(401);
  });

  test('an agent token with the run header speaks on the same routes, as the bridged edition does', async () => {
    const { t, signed, row } = await seeded();
    const headers = { ...signed, 'content-type': 'application/json', 'x-vantage-run': 'session-9' };
    expect((await t.json('/api/v1/session/beat', { method: 'POST', headers, body: '{}' })).status).toBe(200);
    expect((await t.json('/api/v1/session/turn', { method: 'POST', headers, body: JSON.stringify({ turn: 'agent' }) })).body).toEqual({ turn: 'agent' });
    expect(await row('session-9')).toMatchObject({ beats: true, turn: 'agent' });
    // A token that names no run speaks for no session.
    expect((await t.json('/api/v1/session/beat', { method: 'POST', headers: { ...signed, 'content-type': 'application/json' }, body: '{}' })).status).toBe(403);
  });
});
