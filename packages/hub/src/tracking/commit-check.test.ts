import { describe, expect, test } from 'bun:test';
import { gitConnector, GitConfigSchema, memoryLogger, type Batch, type Connector, type FetchLike } from '@vantage/connectors';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { findItem } from './access.ts';
import { notes } from './read.ts';
import { link, move, put } from './write.ts';

const PLAN = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item }
views: []
`;

const REPO = 'gitlab.example.com/acme/platform/shop';
const OLD = `a0a0a0a${'1'.repeat(33)}`;
const BRANCHED = `b0b0b0b${'2'.repeat(33)}`;
/** A commit on main that names AUTH-1, older than the other: the history holds it only while `reaches` is true. */
const GONE = `c0c0c0c${'3'.repeat(33)}`;
let reaches = false;

/** Whether the fake forge has cut a release, v1.0.0, on the commit on main. */
let released = false;

/** A GitLab that holds two commits: one on main, landed in 2025, and one only on a branch. */
const forge: FetchLike = async (input) => {
  const url = String(input);
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
  const commit = /repository\/commits\/([0-9a-f]+)(\/[a-z_]+)?/.exec(url);
  if (url.endsWith('projects/acme%2Fplatform%2Fshop')) return json({ default_branch: 'main' });
  if (url.includes('repository/tags?')) return json(released ? [{ name: 'v1.0.0', commit: { id: OLD } }] : []);
  if (url.includes('repository/commits?ref_name=main')) return json([{ id: OLD, message: 'feat: the old work', committed_date: '2025-06-01T10:00:00.000+00:00' }, ...(reaches ? [{ id: GONE, message: 'feat: the first work\n\nWork: AUTH-1', committed_date: '2025-05-01T10:00:00.000+00:00' }] : [])]);
  if (commit && [OLD, BRANCHED, GONE].some((s) => s.startsWith(commit[1]!))) {
    const full = [OLD, BRANCHED, GONE].find((s) => s.startsWith(commit[1]!))!;
    if (commit[2] === '/refs' && url.includes('type=tag')) return json(released && full !== BRANCHED ? [{ type: 'tag', name: 'v1.0.0' }] : []);
    if (commit[2] === '/refs') return json(full === BRANCHED ? [{ type: 'branch', name: 'spike' }] : [{ type: 'branch', name: 'main' }]);
    if (commit[2] === '/diff') return json([]);
    if (commit[2] === '/merge_requests') return json([]);
    return json({ id: full, message: full === GONE ? 'feat: the first work\n\nWork: AUTH-1' : 'a change', committed_date: full === OLD ? '2025-06-01T10:00:00.000+00:00' : full === GONE ? '2025-05-01T10:00:00.000+00:00' : '2025-07-01T10:00:00.000+00:00' });
  }
  return json({ message: '404 Commit Not Found' }, 404);
};

const base = world(async (t) => {
  const me = await t.bearer('author', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: PLAN }) })).status).toBe(201);
  const config = { forge: 'gitlab', url: 'https://gitlab.example.com/api/v4', repositories: ['acme/platform/shop'] };
  const created = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'git', config, clientId: 'c-git' }) });
  expect(created.status).toBe(201);
  const sourceId = created.body['id'] as string;
  return { config, me, sourceId };
}, { connectors: [gitConnector as Connector] });

async function seeded() {
  const t = await base();
  const { config, me, sourceId } = t.made;
  // The runner's side: read the settings the hub serves, run the git connector against the forge, and push what it read.
  const run = async (): Promise<Batch> => {
    const settings = await t.json(`/api/v1/connector/${sourceId}`, { headers: await t.connector('c-git') });
    const served = GitConfigSchema.parse(settings.body['config']);
    const batches: Batch[] = [];
    for await (const b of gitConnector.discover({ config: served, secrets: async () => '', log: memoryLogger(), now: () => new Date('2026-11-28T12:00:00Z'), signal: new AbortController().signal, fetch: forge })) batches.push(b);
    const res = await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: batches.flatMap((b) => b.changes ?? []) }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
    return batches[0]!;
  };
  return { t, p: me.principal, run };
}

describe('3037: a person names a commit as proof, and the git connector checks it', () => {
  test('a commit on the default branch is linked with the time it landed, as work that landed, which rests the item; one off the branch or unknown comes back as a note', async () => {
    const { t, p, run } = await seeded();
    for (const title of ['Old work', 'Spike work', 'Typo work']) await put(t.ctx, p, { kind: 'PLAN', title }, title);
    const asked = await link(t.ctx, p, 'AUTH-1', { rel: 'proof', target: `commit:${REPO}@${OLD.slice(0, 7)}` }, 'l1');
    expect(asked.line).toContain(`connector shop-code checks commit ${REPO}@${OLD.slice(0, 7)}`);
    await link(t.ctx, p, 'AUTH-2', { rel: 'proof', target: `commit:${REPO}@${BRANCHED}` }, 'l2');
    await link(t.ctx, p, 'AUTH-3', { rel: 'proof', target: `commit:${REPO}@c0ffee1` }, 'l3');
    // Nothing is proof until the connector has checked it.
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.links).toEqual([]);

    const batch = await run();
    expect(batch.changes![0]!.checked!.length).toBe(3);
    const plan = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect(plan.links.filter((l) => l.rel === 'proof').map((l) => l.target)).toEqual([`commit:${REPO}@${OLD}@2025-06-01T10:00:00.000Z`]);
    // Work that landed rests, started, with nobody on it (VAN-3164).
    expect(plan.state).toBe('resting');
    const said = async (key: string) => (await notes(t.ctx, await findItem(t.ctx, p, key))).lines.join('\n');
    expect(await said('AUTH-2')).toContain('is not on main');
    expect(await said('AUTH-3')).toContain(`${REPO} has no commit c0ffee1`);
    expect((await findItem(t.ctx, p, 'AUTH-2')).item.links).toEqual([]);
    // The commit on main waits to be checked again until a release carries it (VAN-3057); the others are answered.
    expect((await t.ctx.db.query<{ sha: string }>('select sha from commit_checks')).map((r) => r.sha)).toEqual([OLD.slice(0, 7)]);
    // Named again once linked, it changes nothing.
    expect((await link(t.ctx, p, 'AUTH-1', { rel: 'proof', target: `commit:${REPO}@${OLD}` }, 'l4')).status).toBe('unchanged');
    expect((await run()).changes![0]!.checked!.length).toBe(1);

    // Reported done, it ships when a release carries the commit, and the check is answered for good.
    await move(t.ctx, p, 'AUTH-1', { to: 'reported', note: 'the old work is done' }, 'm1');
    released = true;
    try {
      expect((await run()).changes![0]!.checked![0]!.release).toEqual({ tag: 'v1.0.0', at: '2025-06-01T10:00:00.000Z' });
    } finally {
      released = false;
    }
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('shipped');
    expect(Number((await t.ctx.db.query<{ n: number }>('select count(*)::int as n from commit_checks'))[0]!.n)).toBe(0);
    expect((await run()).changes![0]!.checked).toBeUndefined();
  });

  test('a commit that names an item and leaves the history a run reads before any release carries it is checked again by the hub, so its item ships when a release does', async () => {
    const { t, p, run } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'First work' }, 'First work');
    const proofs = async (): Promise<string[]> => (await findItem(t.ctx, p, 'AUTH-1')).item.links.filter((l) => l.rel === 'proof').map((l) => l.target);
    // The run reads the commit while its history reaches it, and no release carries it yet.
    reaches = true;
    try {
      await run();
    } finally {
      reaches = false;
    }
    expect(await proofs()).toEqual([`commit:${REPO}@${GONE}@2025-05-01T10:00:00.000Z`]);
    await move(t.ctx, p, 'AUTH-1', { to: 'reported', note: 'the first work is done' }, 'm1');
    // The history no longer reaches it, and a release is cut: this run reads the release, so the hub asks about the commit itself.
    released = true;
    try {
      expect((await run()).changes![0]!.checked).toBeUndefined();
      expect((await t.ctx.db.query<{ sha: string; asked_by: string | null }>('select sha, asked_by from commit_checks'))).toEqual([{ sha: GONE, asked_by: null }]);
      expect((await run()).changes![0]!.checked![0]!.release).toEqual({ tag: 'v1.0.0', at: '2025-06-01T10:00:00.000Z' });
    } finally {
      released = false;
    }
    expect(await proofs()).toEqual([`commit:${REPO}@${GONE}@2025-05-01T10:00:00.000Z`, `release:${REPO}@v1.0.0@2025-06-01T10:00:00.000Z@${GONE}`]);
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('shipped');
    expect(Number((await t.ctx.db.query<{ n: number }>('select count(*)::int as n from commit_checks'))[0]!.n)).toBe(0);
  });

  test('a repository no git connector reads is refused, and a commit with a time typed by hand is never taken', async () => {
    const { t, p } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Elsewhere' }, 'r1');
    const refused = (target: string) => link(t.ctx, p, 'AUTH-1', { rel: 'proof', target }, target).then(() => '', (e: Error) => e.message);
    expect(await refused('commit:github.com/acme/other@abcdef1')).toContain('no git connector reads github.com/acme/other');
    expect(await refused('commit:github.com/acme/other@abcdef1')).toContain('connect it first');
    expect(await refused(`commit:${REPO}@${OLD}@2025-01-01T00:00:00Z`)).toContain('with no time');
  });
});
