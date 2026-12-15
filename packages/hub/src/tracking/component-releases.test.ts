/**
 * A repository that versions each component on its own tags each release
 * `<component>-v<version>` (VAN-3057). The git connector reads those tags
 * as releases by default, as it reads a plain `v<version>`, so agentic work
 * that ships from such a repository moves from shipping to done.
 */
import { describe, expect, test } from 'bun:test';
import { gitConnector, GitConfigSchema, memoryLogger, type Batch, type Connector, type FetchLike } from '@vantage/connectors';
import { world, type TestApp } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { findItem } from './access.ts';
import { proofLine } from './read.ts';
import { tick } from './tick.ts';
import { move, put } from './write.ts';

const TEAM = `title: Team work
kind: { prefix: TW, name: Team work, base: agentic-work }
views: []
`;
const API = 'a'.repeat(40);
const WORKER = 'b'.repeat(40);
const LATER = 'c'.repeat(40);

/** Main, oldest first: two commits for AUTH-1 in two components, then one for AUTH-2. */
const MAIN = [
  { sha: API, at: '2026-11-01T10:00:00Z', message: 'feat(api): cache the prices\n\nWork: AUTH-1', file: 'api/prices.ts' },
  { sha: WORKER, at: '2026-11-02T10:00:00Z', message: 'feat(worker): empty the cache\n\nWork: AUTH-1', file: 'worker/cache.ts' },
  { sha: LATER, at: '2026-11-03T10:00:00Z', message: 'fix(api): retry\n\nWork: AUTH-2', file: 'api/retry.ts' },
];

/** A GitHub holding MAIN on a straight history, with the tags the test has cut. */
function forge(tags: { name: string; sha: string }[]): FetchLike {
  const place = (sha: string): number => MAIN.findIndex((c) => c.sha === sha);
  return async (input) => {
    const url = String(input).replace('https://api.github.com/repos/acme/shop', '');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url === '') return json({ default_branch: 'main' });
    if (url.startsWith('/commits?sha=main')) return json(url.includes('page=1') ? [...MAIN].reverse().map((c) => ({ sha: c.sha })) : []);
    if (url.startsWith('/tags?')) return json(url.includes('page=1') ? tags.map((t) => ({ name: t.name, commit: { sha: t.sha } })) : []);
    const compare = /^\/compare\/(.+?)\.\.\.([0-9a-f]+)/.exec(url);
    if (compare) {
      const tag = tags.find((t) => t.name === decodeURIComponent(compare[1]!));
      return json({ status: tag && place(compare[2]!) <= place(tag.sha) ? 'behind' : 'ahead' });
    }
    const commit = /^\/commits\/([0-9a-f]+)(\/pulls)?/.exec(url);
    const c = commit && MAIN.find((x) => x.sha === commit[1]);
    if (c && commit[2]) return json([]);
    if (c) return json({ sha: c.sha, commit: { message: c.message, author: { name: 'Ada Example', email: 'ada@example.com', date: c.at }, committer: { date: c.at } }, files: [{ filename: c.file }] });
    return json({ message: 'Not Found' }, 404);
  };
}

/** The runner's side: read the settings the hub serves, run the git connector against the forge, and push what it read. */
function runner(t: TestApp, sourceId: string) {
  return async (tags: { name: string; sha: string }[]): Promise<void> => {
    const settings = await t.json(`/api/v1/connector/${sourceId}`, { headers: await t.connector('c-git') });
    const served = GitConfigSchema.parse(settings.body['config']);
    const batches: Batch[] = [];
    for await (const b of gitConnector.discover({ config: served, secrets: async () => '', log: memoryLogger(), now: () => new Date('2026-11-28T12:00:00Z'), signal: new AbortController().signal, fetch: forge(tags) })) batches.push(b);
    const res = await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: batches.flatMap((b) => b.changes ?? []) }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
  };
}

/** Two items of agentic work, every commit landed and no tag cut yet, each waiting in shipping on its release. */
const base = world(async (t) => {
  const me = await t.bearer('author', { admin: true });
  const checker = await t.bearer('checker');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  await t.ctx.db.query(`insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $1, 'author' from workspaces where slug = $2`, [checker.principal.userId, ws]);
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: TEAM }) })).status).toBe(201);
  // The default release rule: the config names none.
  const created = await t.json(`/api/v1/workspaces/${ws}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'git', config: { repositories: ['acme/shop'] }, clientId: 'c-git' }) });
  expect(created.status).toBe(201);
  const sourceId = created.body['id'] as string;
  for (const [title, ref] of [['Cache the prices', 'p1'], ['Retry a price', 'p2']] as const) await put(t.ctx, me.principal, { kind: 'TW', title, owner: 'me', labels: { size: 'small' }, body: '## Done when\n\n- A price shows in a second.\n' }, ref);
  for (const key of ['AUTH-1', 'AUTH-2']) {
    await move(t.ctx, me.principal, key, { to: 'shaping' }, `${key}-s`);
    await move(t.ctx, me.principal, key, { to: 'ready' }, `${key}-r`);
    await move(t.ctx, checker.principal, key, { to: 'building' }, `${key}-b`);
  }
  // The builder ticks its line and reports each item done; in a repository the hub has seen no release of,
  // landing passes the check, and the item waits in shipping on its release.
  await runner(t, sourceId)([]);
  for (const key of ['AUTH-1', 'AUTH-2']) {
    await tick(t.ctx, checker.principal, key, { criterion: 1, check: 'bun test prices.test.ts: 4 pass' }, `${key}-t`);
    await move(t.ctx, checker.principal, key, { to: 'verifying', note: 'Built.' }, `${key}-v`);
  }
  return { me: me.principal, sourceId };
}, { connectors: [gitConnector as Connector] });

async function seeded() {
  const t = await base();
  const { me, sourceId } = t.made;
  const state = async (key: string): Promise<string> => (await findItem(t.ctx, me, key)).item.state;
  const proof = async (key: string): Promise<string> => proofLine(t.ctx.db, (await findItem(t.ctx, me, key)).item);
  expect([await state('AUTH-1'), await state('AUTH-2')]).toEqual(['shipping', 'shipping']);
  return { run: runner(t, sourceId), state, proof };
}

describe('3057: a component\'s release tag ships agentic work', () => {
  test('component tags carry every commit of an item to done, named on its card; a commit in no tag holds its item in shipping', async () => {
    const { run, state, proof } = await seeded();
    expect(await proof('AUTH-1')).toBe('2 commits landed; newest 2026-11-02');
    await run([{ name: 'api-v3.16.0', sha: API }, { name: 'worker-v0.1.31', sha: WORKER }]);
    expect(await state('AUTH-1')).toBe('done');
    expect(await proof('AUTH-1')).toContain('2 commits landed, all released, newest release shop worker-v0.1.31');
    expect(await state('AUTH-2')).toBe('shipping');
    expect(await proof('AUTH-2')).toBe('1 commit landed; newest 2026-11-03');
  });

  test('a plain version tag still ships', async () => {
    const { run, state, proof } = await seeded();
    await run([{ name: 'v3.148.0', sha: LATER }]);
    expect([await state('AUTH-1'), await state('AUTH-2')]).toEqual(['done', 'done']);
    expect(await proof('AUTH-2')).toContain('1 commit landed, all released, newest release shop v3.148.0');
  });
});
