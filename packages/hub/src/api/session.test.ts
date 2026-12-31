/** A session reports its own run, with a token or with the key it registered (VAN-3167). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { agentsShown } from '../auth/agents-shown.ts';
import { reportSpend } from '../tracking/spend.ts';
import { showcase } from '../tracking/showcase.ts';
import { attach, note, put } from '../tracking/write.ts';
import { claim } from '../tracking/work.ts';
import { fileStep } from '../tracking/step-ask.ts';
import type { Principal } from '../auth/principal.ts';
import { createConversation } from '../sprout/store.ts';
import { claimStarted } from '../tracking/liveness.ts';
import { floorRuns } from '../floor/read.ts';
import { runSpans } from '../floor/spans.ts';
import { changeLayer } from '../decisions/policy-text.ts';
import { featureThing, writeTies } from '../catalog/feature-text.ts';
import type { Changes } from '@vantage/connectors';
import { putSecret } from '../secrets.ts';
import { tieCommits } from '../catalog/feature-ties.ts';
import { keepCommits } from '../analytics/commits.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const KEY = 'k'.repeat(43);
const INIT = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'claude-code', version: '2.1.0' } } });
const MCP = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };

/** Ada's agent with its token, Grace's with hers, and two of Ada's items handed to agents. */
const shop = world(async (t) => {
  const me = await t.bearer('ada');
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  const { plaintext } = await createToken(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, kind: 'personal', name: 'claude-code', agentId: agent.id });
  const them = await t.bearer('grace');
  const theirs = await createAgent(t.ctx.db, { orgId: them.principal.orgId, userId: them.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-2' });
  const other = (await createToken(t.ctx.db, { orgId: them.principal.orgId, userId: them.principal.userId, kind: 'personal', name: 'claude-code', agentId: theirs.id })).plaintext;
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) });
  for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, body: '## Done when\n- Prices come from the cache.', owner: 'me', delegate: true }, `p${i}`);
  return { principal: me.principal as Principal, agentId: agent.id, token: plaintext, other };
});

async function seeded(o: Parameters<typeof shop>[0] = {}) {
  const t = await shop(o);
  const { principal, agentId, token, other } = t.made;
  const signed = { authorization: `Bearer ${token}` };
  const run = (id: string): Principal => ({ ...principal, agent: { id: agentId, label: 'claude-code on laptop-1' }, surface: 'mcp', run: id });
  /** The session's connection starts: signed in, with its run and its key. */
  const connect = (id: string, key: string, headers: Record<string, string> = signed) => t.app.request('/mcp', { method: 'POST', headers: { ...MCP, ...headers, 'x-vantage-run': id, 'x-vantage-run-key': key }, body: INIT });
  /** A hook's call: the run, and its key as the bearer, so a front door lets it through as it does a token. */
  const hook = (path: string, id: string, key: string, body: unknown = {}) => t.json(`/api/v1/session/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-vantage-run': id, authorization: `Bearer vrk_${key}` }, body: JSON.stringify(body) });
  const row = async (id: string) => (await t.ctx.db.query<{ beats: boolean; ended: string | null; turn: string | null; title: string | null; key_hash: string | null; seat: unknown; facts: unknown }>('select beats, ended, turn, title, key_hash, seat, facts from runs where id = $1', [id]))[0];
  return { t, signed, run, connect, hook, row, other: { authorization: `Bearer ${other}` } };
}

describe('a session reports its own run', () => {
  test('a key a connection registers is kept as a hash, and beats, sets the turn, names, reports commits, and ends its run, with no token', async () => {
    const { t, connect, hook, row } = await seeded();
    const res = await connect('session-1', KEY);
    expect([res.status, res.headers.get('mcp-session-id')]).toEqual([200, 'session-1']);
    const kept = await row('session-1');
    expect(kept?.key_hash).toMatch(/^[0-9a-f]{64}$/);
    // The row a key makes does not beat: a session whose loop never starts keeps the timer.
    expect(kept?.beats).toBe(false);
    const beat = await hook('beat', 'session-1', KEY, { seat: { machine: 'laptop-1', app: 'claude', session: 'session-1', dir: '/home/ada/shop' }, facts: { repository: 'github.com/example/shop', branch: 'main', commit: 'abc1234', uncommitted: 2 } });
    expect([beat.status, beat.body]).toEqual([200, { back: [], taken: [] }]);
    expect((await hook('turn', 'session-1', KEY, { turn: 'agent' })).body).toEqual({ turn: 'agent' });
    // A harness's note about the message is never the name (VAN-3169): alone it names nothing, and before the task it is skipped.
    expect((await hook('name', 'session-1', KEY, { title: '[Sent by a tool, not typed in this chat.]\n' })).body).toEqual({ title: null });
    expect((await hook('name', 'session-1', KEY, { title: '[Sent by a tool, not typed in this chat.]\n\n  Cache the prices   for the shop\nand then the rest' })).body).toEqual({ title: 'Cache the prices for the shop' });
    // The first name holds.
    expect((await hook('name', 'session-1', KEY, { title: 'Something else' })).body).toEqual({ title: 'Cache the prices for the shop' });
    expect(await row('session-1')).toMatchObject({ beats: true, ended: null, turn: 'agent', title: 'Cache the prices for the shop', seat: { machine: 'laptop-1', dir: '/home/ada/shop' }, facts: { branch: 'main' } });
    // Each commit is kept once, and a sha that is not one is refused.
    expect((await hook('commits', 'session-1', KEY, { shas: ['3deddf15d', '3DEDDF15D'] })).body).toEqual({ kept: 1 });
    expect((await hook('commits', 'session-1', KEY, { shas: ['3deddf15d'] })).status).toBe(200);
    expect((await t.ctx.db.query<{ run_id: string; sha: string }>('select run_id, sha from run_commits')).map((r) => [r.run_id, r.sha])).toEqual([['session-1', '3deddf15d']]);
    expect((await hook('commits', 'session-1', KEY, { shas: ['main'] })).status).toBe(400);
    expect((await hook('stop', 'session-1', KEY)).body).toEqual({});
    expect((await row('session-1'))?.turn).toBe('person');
    expect((await hook('end', 'session-1', KEY)).body).toEqual({ released: [] });
    expect((await row('session-1'))?.ended).toBe('exited');
  });

  test('what a session asks in its app is kept for its own person by its label or its question alone, and closes with its call or its turn', async () => {
    const { t, connect, hook, signed, other } = await seeded();
    await connect('session-1', KEY);
    expect((await hook('beat', 'session-1', KEY, { seat: { machine: 'laptop-1', app: 't3', session: 'session-1', thread: 'thread-1' } }))).toMatchObject({ status: 200 });
    const kept = () => t.ctx.db.query<{ call: string; body: unknown; link: string | null }>('select call, body, link from run_asks order by call');
    const secret = { call: 'toolu_1', kind: 'secret', label: 'The deploy key' };
    // A value beside the label is refused whole, so none is ever kept.
    expect((await hook('ask', 'session-1', KEY, { ...secret, value: 'hunter2' })).status).toBe(400);
    expect((await hook('ask', 'session-1', KEY, secret)).body).toEqual({ kept: true });
    expect((await hook('ask', 'session-1', KEY, { call: 'toolu_1', link: 'javascript:alert(1)' })).status).toBe(400);
    await hook('ask', 'session-1', KEY, { call: 'toolu_1', link: 'https://app.example.com/threads/1' });
    await hook('ask', 'session-1', KEY, { call: 'toolu_2', kind: 'plan', plan: '# The plan' });
    expect(await kept()).toEqual([{ call: 'toolu_1', body: { label: 'The deploy key' }, link: 'https://app.example.com/threads/1' }, { call: 'toolu_2', body: { plan: '# The plan' }, link: null }]);
    const page = async (headers: Record<string, string>) => (await t.app.request('/runs/session-1', { headers })).text();
    expect(await page(signed)).toContain('The deploy key');
    expect(await page(other)).not.toContain('The deploy key');
    expect((await hook('ask-end', 'session-1', KEY, { call: 'toolu_1' })).body).toEqual({ closed: 1 });
    await hook('stop', 'session-1', KEY, {});
    expect(await kept()).toEqual([]);
  });

  test('a stop while a piece of the order is the run\'s own answers the hook\'s block', async () => {
    const { t, run, connect, hook } = await seeded();
    await connect('session-1', KEY);
    await hook('beat', 'session-1', KEY);
    await claim(t.ctx, run('session-1'), 'ADA-1', undefined, 'c1', { words: 'Do both', items: ['ADA-1', 'ADA-2'] });
    const stop = await hook('stop', 'session-1', KEY);
    expect(stop.body['decision']).toBe('block');
    expect(String(stop.body['reason'])).toContain('ADA-2');
    // Sent back once: a session that acted on no piece is not sent back in a loop.
    expect((await hook('stop', 'session-1', KEY)).body).toEqual({});
    // Once it acts on a piece, the pieces stand somewhere new, and a stop sends it back again.
    await note(t.ctx, run('session-1'), 'ADA-1', 'Started on the shelves.', 'n1');
    expect((await hook('stop', 'session-1', KEY)).body['decision']).toBe('block');
  });

  test('a changed screen with no picture, and a picture line open on work it said is done, go back once for each commit until they are shown', async () => {
    const { t, run, connect, hook } = await seeded();
    await connect('session-1', KEY);
    await hook('beat', 'session-1', KEY);
    const me = run('session-1');
    const reason = async (): Promise<string | undefined> => (await hook('stop', 'session-1', KEY)).body['reason'] as string | undefined;
    const commit = (sha: string, message: string, files: string[]) => hook('commits', 'session-1', KEY, { shas: [sha], made: [{ sha, message, files }] });
    await put(t.ctx, me, { kind: 'SW', title: 'Show the cached price', owner: 'me', body: '## Done when\n- The board shows the cached price. (picture)' }, 'show');
    // Code no person sees, and a screen's own test, ask for nothing; nor does a commit reported by its sha alone.
    await commit('aaaaaaa1', 'feat: cache\n\nFixes ADA-1', ['src/cache.ts', 'src/board.test.tsx']);
    await hook('commits', 'session-1', KEY, { shas: ['aaaaaaa2'] });
    expect(await reason()).toBeUndefined();
    await commit('aaaaaaa3', 'feat: board\n\nWork: ADA-2', ['src/board.tsx']);
    const asked = await reason();
    expect(asked).toContain('ADA-2 (Read through the cache)');
    expect(asked).toContain('your commits changed what a person sees (src/board.tsx), and no picture shows it');
    expect(await reason()).toBeUndefined();
    // A picture from before the change shows nothing of it; one from after does.
    const png = { contentType: 'image/png', body: Uint8Array.from([0x89, 0x50, 0x4e, 0x47]) };
    await attach(t.ctx, me, 'ADA-2', { name: 'old.png', ...png, shot: { screen: 'Board', when: 'before' } }, 'a1');
    await commit('aaaaaaa4', 'fix: board\n\nWork: ADA-2', ['src/board.css']);
    expect(await reason()).toContain('src/board.tsx, src/board.css');
    await attach(t.ctx, me, 'ADA-2', { name: 'new.png', ...png, shot: { screen: 'Board', when: 'after' } }, 'a2');
    await commit('aaaaaaa5', 'fix: board again\n\nWork: ADA-2', ['src/board.css']);
    expect(await reason()).toBeUndefined();
    // A note that says why answers the screen, never the line that asks for a picture.
    await commit('aaaaaaa6', 'refactor: board\n\nFixes ADA-3', ['src/board.tsx']);
    await note(t.ctx, me, 'ADA-3', 'No picture: the board draws the same, from a new file.', 'n1');
    const line = await reason();
    expect(line).toContain('you said it is done, and line 1 still needs a picture');
    expect(line).not.toContain('what a person sees');
  });

  test('a finished item a person asked a showcase of goes back once for its page, takes it before its release, and goes back again when later work follows the page', async () => {
    const { t, run, connect, hook } = await seeded();
    await connect('session-1', KEY);
    await hook('beat', 'session-1', KEY);
    const me = run('session-1');
    const reason = async (): Promise<string | undefined> => (await hook('stop', 'session-1', KEY)).body['reason'] as string | undefined;
    const commit = (sha: string, message: string) => hook('commits', 'session-1', KEY, { shas: [sha], made: [{ sha, message, files: [] }] });
    const page = { contentType: 'text/html', body: new TextEncoder().encode('<!doctype html><p>Prices are fast.</p>') };
    await attach(t.ctx, me, 'ADA-2', { name: 'page.html', ...page }, 'page-1');
    // An open item nobody marked takes no page.
    await expect(showcase(t.ctx, me, 'ADA-2', { file: 'page.html', sentence: 'Prices are fast.' }, 's0')).rejects.toThrow('not done');
    await showcase(t.ctx, me, 'ADA-2', { ask: 'store managers' }, 's1');
    await commit('aaaaaaa1', 'feat: read the cache\n\nWork: ADA-2');
    expect(await reason()).toBeUndefined();
    await commit('aaaaaaa2', 'feat: show the price\n\nFixes ADA-2');
    expect(await reason()).toContain('a person asked for its showcase, for store managers, and it has no page');
    expect(await reason()).toBeUndefined();
    await showcase(t.ctx, me, 'ADA-2', { file: 'page.html', sentence: 'Prices are fast.' }, 's2');
    await commit('aaaaaaa3', 'chore: tidy\n\nWork: ADA-2');
    expect(await reason()).toBeUndefined();
    await commit('aaaaaaa4', 'fix: round the price\n\nWork: ADA-2');
    expect(await reason()).toContain('your commits came after the page');
    await showcase(t.ctx, me, 'ADA-2', { unask: true }, 's3');
    await commit('aaaaaaa5', 'fix: round it up\n\nWork: ADA-2');
    expect(await reason()).toBeUndefined();
  });

  test('new work with no item and a fix with no feature go back once for each commit; a tie said before the commit lands holds after it; where every change needs an item, a fix owes one too', async () => {
    const cart = 'github/example/shop/cart';
    const listed = (blueprint: string) => ({ rows: blueprint === 'sw_feature' ? [{ key: cart, values: [cart] }] : [] });
    const fetch = Object.assign(async (_: string | URL | Request, init?: RequestInit) => Response.json(listed((JSON.parse(String(init?.body ?? '{}')) as { sources?: { blueprint: string }[] }).sources?.[0]?.blueprint ?? '')), { preconnect: () => undefined });
    const { t, run, connect, hook } = await seeded({ env: { CATALOG_ASK: JSON.stringify({ url: 'https://catalog.example.com', token: 'catalog-ask' }) }, fetch });
    const me = run('session-1');
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, me.orgId, 'catalog-ask', 'ask-123');
    const ws = (await t.ctx.db.query<{ id: string; slug: string }>("select id, slug from workspaces where slug like 'ada%'"))[0]!;
    await connect('session-1', KEY);
    await hook('beat', 'session-1', KEY);
    const repository = 'github.com/example/shop';
    const commit = (n: number, message: string) => hook('commits', 'session-1', KEY, { shas: [`${n}`.repeat(40)], made: [{ sha: `${n}`.repeat(40), message, files: [], repository, workspace: ws.slug }] });
    const reason = async (): Promise<string> => ((await hook('stop', 'session-1', KEY)).body['reason'] as string | undefined) ?? '';
    await commit(1, 'feat(cart): save the cart');
    await commit(2, 'fix(cart): keep the coupon');
    await commit(3, 'fix(cart): round the total\n\nFeature: cart');
    await commit(4, 'chore: tidy');
    const asked = await reason();
    expect(asked).toContain(`new work with no item (guide#what-work-needs-an-item):\n- ${repository}@111111111: feat(cart): save the cart\n`);
    expect(asked).toContain(`These fixes name no feature:\n- ${repository}@222222222: fix(cart): keep the coupon\n`);
    expect(asked).not.toContain('round the total');
    expect(await reason()).toBe('');
    // The tie is kept on the commit its session made, and the landing keeps it.
    expect((await writeTies(t.ctx, me, `commits:\n  ${repository}@2222222: cart`)).message).toBe('tied 1 commit');
    await expect(writeTies(t.ctx, me, `commits:\n  ${repository}@2222222: basket`)).rejects.toThrow(/nothing was tied: .* lists no one feature basket/);
    const landed: Changes = { repository, branch: 'main', counted: true, head: '2'.repeat(40), commits: [{ sha: '2'.repeat(40), at: new Date().toISOString(), title: 'fix(cart): keep the coupon', files: [] }] };
    await keepCommits(t.ctx.db, { id: 'src-git', org_id: me.orgId, workspace_id: ws.id }, [landed]);
    expect(await tieCommits(t.ctx, me.orgId, [landed])).toEqual([]);
    expect((await featureThing(t.ctx, me, cart)).text).toContain(`fix(cart): keep the coupon (${repository}@222222222)`);
    await changeLayer(t.ctx, (await t.bearer('admin', { admin: true })).principal, { kind: 'estate' }, { work: 'all' }, 'api');
    await commit(5, 'fix(cart): round it again\n\nFeature: cart');
    expect(await reason()).toContain('fix(cart): round it again');
    // The same rule, read by the repository's own check before a branch merges.
    const check = await t.json(`/api/v1/workspaces/${ws.slug}/unfiled`, { method: 'POST', headers: (await t.bearer('ada')).headers, body: JSON.stringify({ commits: [{ sha: 'a'.repeat(40), message: 'docs: a page' }, { sha: 'b'.repeat(40), message: 'docs: a page\n\nWork: ADA-1' }, { sha: 'c'.repeat(40), message: 'docs: a page\n\nWork: ADA-99' }] }) });
    expect((check.body as { unfiled: { sha: string }[] }).unfiled.map((c) => c.sha[0])).toEqual(['a', 'c']);
  });

  test('a finish that keeps the conversation open with no card for its ask is sent back once, and passes once a step has its card', async () => {
    const { t, run, connect, hook } = await seeded();
    await connect('session-1', KEY);
    await hook('beat', 'session-1', KEY);
    const stop = await hook('stop', 'session-1', KEY, { keepOpen: true });
    expect(stop.body['decision']).toBe('block');
    expect(String(stop.body['reason'])).toContain('task and steps');
    // Sent back once: the turn a hook already sent back ends.
    expect((await hook('stop', 'session-1', KEY, { keepOpen: true, again: true })).body).toEqual({});
    await fileStep(t.ctx, run('session-1'), 'ADA-1', { steps: [{ title: 'Sign in to the payment sandbox', needs: 'sign-in', because: 'No tool signs in there as them.', body: 'Sign in with your own account, then do it there.', blocks: 1, unseen: 'Only the sandbox knows who is signed in.', verify: 'Try what the step was for, and see it work.' }] }, 's1');
    expect((await hook('stop', 'session-1', KEY, { keepOpen: true })).body).toEqual({});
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
    const { connect, hook, row, other } = await seeded();
    await connect('session-1', KEY);
    const before = (await row('session-1'))?.key_hash;
    const stolen = 's'.repeat(43);
    expect((await connect('session-1', stolen, other)).status).toBe(200);
    expect((await row('session-1'))?.key_hash).toBe(before);
    expect((await hook('end', 'session-1', stolen)).status).toBe(401);
  });

  test('a session says when it opened: its start moves back, never forward, and work from before the hub heard of it can be filed', async () => {
    const { t, run, connect, hook, other } = await seeded();
    await connect('session-1', KEY);
    await hook('beat', 'session-1', KEY);
    const started = async () => (await t.ctx.db.query<{ started_at: Date }>('select started_at from runs where id = $1', ['session-1']))[0]!.started_at.toISOString();
    const heard = await started();
    const yesterday = new Date(Date.parse(heard) - 86_400_000).toISOString();
    const worked = new Date(Date.parse(heard) - 3_600_000).toISOString();
    // The hub first heard of the session today, so work from before that is no part of it yet.
    await expect(claim(t.ctx, run('session-1'), 'ADA-1', undefined, 'c0', undefined, undefined, worked)).rejects.toThrow("no earlier than your session's start");
    expect((await hook('opened', 'session-1', KEY, { at: yesterday })).body).toEqual({ started: yesterday });
    // Never forward, and never from a clock ahead of the hub's.
    expect((await hook('opened', 'session-1', KEY, { at: heard })).body).toEqual({ started: yesterday });
    expect((await hook('opened', 'session-1', KEY, { at: new Date(Date.now() + 3_600_000).toISOString() })).status).toBe(400);
    expect((await hook('opened', 'session-1', KEY, { at: 'yesterday' })).status).toBe(400);
    // Another person's word moves nothing.
    expect((await t.json('/api/v1/session/opened', { method: 'POST', headers: { ...other, 'content-type': 'application/json', 'x-vantage-run': 'session-1' }, body: JSON.stringify({ at: new Date(Date.parse(yesterday) - 86_400_000).toISOString() }) })).body).toEqual({ started: null });
    expect(await started()).toBe(yesterday);
    await claim(t.ctx, run('session-1'), 'ADA-1', undefined, 'c1', undefined, undefined, worked);
    expect((await t.ctx.db.query<{ began: string }>("select data ->> 'began' as began from item_events where type = 'claimed'"))[0]?.began).toBe(worked);
  });

  test('a connection that starts before its session names a run is that session\'s run from the session\'s first report on', async () => {
    const { t, signed, hook, row } = await seeded();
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
    expect((await t.json('/api/v1/items/ADA-1/hold', { method: 'POST', headers: { ...tool, 'idempotency-key': 'c1' }, body: JSON.stringify({ claim: true }) })).status).toBe(200);
    expect(await claimed()).toBe('session-1');
    // The run that holds the claim is the one its tools write as.
    expect((await t.json('/api/v1/items/ADA-1/notes', { method: 'POST', headers: { ...tool, 'idempotency-key': 'n1' }, body: JSON.stringify({ text: 'The cache reads through.' }) })).status).toBe(200);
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

  test("a person's own token with no agent, given to a plugin, still keeps its session's key, so the session's reports land", async () => {
    const { t, connect, hook, row } = await seeded();
    const { principal } = t.made;
    const own = (await createToken(t.ctx.db, { orgId: principal.orgId, userId: principal.userId, kind: 'personal', name: 'Laptop' })).plaintext;
    expect((await connect('session-9', KEY, { authorization: `Bearer ${own}` })).status).toBe(200);
    expect((await row('session-9'))?.key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect((await hook('beat', 'session-9', KEY)).status).toBe(200);
  });

  test("an agent signed in under a name that says no AI reads as the AI its session says at its start, else the first model it reports, and a job never reads as its person's agent", async () => {
    const { t, run } = await seeded();
    const { orgId, userId } = t.made.principal;
    const plain = await createAgent(t.ctx.db, { orgId, userId, name: 'shop-tools', client: 'shop-tools', host: 'laptop-1' });
    const { plaintext } = await createToken(t.ctx.db, { orgId, userId, kind: 'personal', name: 'shop-tools', agentId: plain.id });
    const beat = (id: string, more: Record<string, string> = {}) =>
      t.json('/api/v1/session/beat', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${plaintext}`, 'x-vantage-run': id, ...more }, body: JSON.stringify({ seat: { machine: 'laptop-1', app: 't3', session: id } }) });
    const shown = async (id: string) => (await agentsShown(t.ctx.db, orgId, [{ run: id }]))({ run: id });
    await beat('says', { 'x-vantage-agent': 'codex' });
    expect(await shown('says')).toMatchObject({ ai: 'openai', person: { id: userId }, place: { on: 'computer', text: 'laptop-1, in T3 Code' } });
    await beat('silent');
    expect((await shown('silent')).ai).toBeUndefined();
    const p: Principal = { ...run('silent'), agent: { id: plain.id, label: 'shop-tools on laptop-1' } };
    await reportSpend(t.ctx, p, 'silent', { usage: [{ model: 'claude-opus', input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }] });
    expect((await shown('silent')).ai).toBe('claude');
    await beat('nightly', { 'x-vantage-run-kind': 'routine:1' });
    const job = await shown('nightly');
    expect([job.job, job.person]).toEqual(['Shop tools', undefined]);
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

  test("a builder its person's Start opened on their machine holds the item from its session's first beat, so the item never stands as nobody's while it works", async () => {
    const { t, signed } = await seeded();
    const { principal } = t.made;
    const [a, b] = await t.ctx.db.query<{ id: string }>("select id from items where title in ('Cache the prices', 'Read through the cache') order by title");
    const started = async (item: string, session: string | null) => {
      const c = await createConversation(t.ctx.db, principal, 'claude-opus-5-5', 'laptop-1', undefined, undefined, { id: item, works: 'start' });
      if (session) await t.ctx.db.query("update sprout_hosted set state = 'open', session = $2, turn = 'trn_1' where conversation_id = $1", [c.id, session]);
      return c;
    };
    const beat = (run: string, thread: string) => t.json('/api/v1/session/beat', { method: 'POST', headers: { ...signed, 'content-type': 'application/json', 'x-vantage-run': run }, body: JSON.stringify({ seat: { machine: 'laptop-1', app: 't3', thread, session: run } }) });
    const holder = async (id: string) => (await t.ctx.db.query<{ run: string | null }>('select case when claim_until > now() then claim_run end as run from item_rows where id = $1', [id]))[0]?.run;
    // The host named the session before the builder's first beat.
    await started(a!.id, 'thread-1');
    expect((await beat('session-1', 'thread-1')).status).toBe(200);
    expect(await holder(a!.id)).toBe('session-1');
    // The hub wrote that claim, not the session: the builder is still at work on every list, with its item on its lane.
    expect((await floorRuns(t.ctx, principal)).map((r) => [r.id, r.state, r.live, r.claimed, r.items])).toEqual([['session-1', 'working', true, true, 1]]);
    expect((await runSpans(t.ctx, principal, ['session-1'], new Date(Date.now() - 60_000))).map((s) => [s.run, s.to])).toEqual([['session-1', null]]);
    // The builder beat first; the claim comes when the host names the session.
    const c = await started(b!.id, null);
    await beat('session-2', 'thread-2');
    expect(await holder(b!.id)).toBeNull();
    await t.ctx.db.query("update sprout_hosted set state = 'open', session = 'thread-2', turn = 'trn_2' where conversation_id = $1", [c.id]);
    await claimStarted(t.ctx, principal.orgId, 'thread-2');
    expect(await holder(b!.id)).toBe('session-2');
  });
});
