import { describe, expect, test } from 'bun:test';
import { gitConnector, GitConfigSchema, memoryLogger, type Batch, type Connector, type FetchLike } from '@vantage/connectors';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { findItem, type Found } from './access.ts';
import { cardOf, linksOf, notes } from './read.ts';
import { link, move, put } from './write.ts';

const PLAN = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item }
views: []
`;

const REPO = 'gitlab.example.com/acme/platform/shop';
const LANDED = `a0a0a0a0a${'1'.repeat(31)}`;
const FAILED = `f0f0f0f0f${'2'.repeat(31)}`;

/** How the landed commit's pipeline stands on the fake forge. */
let pipeline: 'running' | 'success' = 'running';

const LOG = `$ release-damnit verify\nrelease-damnit verify: ${LANDED.slice(0, 9)} landed by lander@example.com at 2025-06-01 10:00 UTC: "make check" passed on tree 1a2b3c4d5\n`;

/** A GitLab with two commits on main: one whose release pipeline verifies it once it finishes, and one whose pipeline failed. */
const forge: FetchLike = async (input) => {
  const url = String(input);
  const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } });
  const commit = /repository\/commits\/([0-9a-f]+)(\/[a-z_]+)?/.exec(url);
  if (url.endsWith('projects/acme%2Fplatform%2Fshop')) return json({ default_branch: 'main' });
  if (url.includes('repository/tags?')) return json([]);
  if (url.includes('repository/commits?ref_name=main')) return json([{ id: FAILED, message: 'fix: the other work', committed_date: '2025-06-02T10:00:00.000+00:00' }, { id: LANDED, message: 'feat: the work', committed_date: '2025-06-01T10:00:00.000+00:00' }]);
  if (url.includes(`pipelines?sha=${LANDED}`)) return json([{ id: 41, status: pipeline, updated_at: '2025-06-01T10:08:00.000Z' }]);
  if (url.includes(`pipelines?sha=${FAILED}`)) return json([{ id: 42, status: 'failed', updated_at: '2025-06-02T10:05:00.000Z' }]);
  if (url.includes('pipelines/41/jobs')) return json([{ id: 7, name: 'release', status: 'success' }]);
  if (url.includes('jobs/7/trace')) return new Response(LOG);
  if (commit) {
    const full = [LANDED, FAILED].find((s) => s.startsWith(commit[1]!));
    if (!full) return new Response('{"message":"404 Commit Not Found"}', { status: 404 });
    if (commit[2] === '/refs') return json(url.includes('type=tag') ? [] : [{ type: 'branch', name: 'main' }]);
    if (commit[2] === '/diff' || commit[2] === '/merge_requests') return json([]);
    return json({ id: full, message: 'a change', committed_date: full === LANDED ? '2025-06-01T10:00:00.000+00:00' : '2025-06-02T10:00:00.000+00:00' });
  }
  return new Response('{"message":"404"}', { status: 404 });
};

const base = world(async (t) => {
  const me = await t.bearer('author', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: PLAN }) })).status).toBe(201);
  // Landing is the release here, so no tag ever carries these commits: only the pipeline can ship the item.
  const config = { forge: 'gitlab', url: 'https://gitlab.example.com/api/v4', repositories: ['acme/platform/shop'], releases: false };
  const created = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'git', config, clientId: 'c-git' }) });
  const sourceId = created.body['id'] as string;
  const reads: string[] = [];
  return { config, me, reads, sourceId };
}, { connectors: [gitConnector as Connector] });

async function seeded() {
  const t = await base();
  const { config, me, reads, sourceId } = t.made;
  const run = async (): Promise<Batch> => {
    const settings = await t.json(`/api/v1/connector/${sourceId}`, { headers: await t.connector('c-git') });
    const served = GitConfigSchema.parse(settings.body['config']);
    const batches: Batch[] = [];
    const fetch: FetchLike = (input, init) => (reads.push(String(input)), forge(input, init));
    for await (const b of gitConnector.discover({ config: served, secrets: async () => '', log: memoryLogger(), now: () => new Date('2025-06-03T12:00:00Z'), signal: new AbortController().signal, fetch })) batches.push(b);
    expect((await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: batches.flatMap((b) => b.changes ?? []) }) })).status).toBe(202);
    await createWorker(t.ctx).drain();
    return batches[0]!;
  };
  return { t, p: me.principal, run, reads };
}

describe('3070: an item names a commit\'s pipeline as proof, and ships once it passed release-damnit verify', () => {
  test('a running pipeline is asked again; verified, it is linked and ships the item reported done; a failed one comes back as a note', async () => {
    const { t, p, run, reads } = await seeded();
    for (const title of ['Landed work', 'Broken work']) await put(t.ctx, p, { kind: 'PLAN', title }, title);
    for (const key of ['AUTH-1', 'AUTH-2']) await move(t.ctx, p, key, { to: 'reported', note: 'done, waiting on its pipeline' }, `m-${key}`);
    const asked = await link(t.ctx, p, 'AUTH-1', { rel: 'proof', target: `pipeline:${REPO}@${LANDED.slice(0, 9)}` }, 'l1');
    expect(asked.line).toContain(`checks the pipeline of commit ${REPO}@${LANDED.slice(0, 8)}`);
    await link(t.ctx, p, 'AUTH-2', { rel: 'proof', target: `pipeline:${REPO}@${FAILED}` }, 'l2');
    const item = async (key: string): Promise<Found> => findItem(t.ctx, p, key);

    // Running: the commit is linked, nothing is verified, and the check stays.
    expect((await run()).changes![0]!.checked!.find((k) => k.sha === LANDED.slice(0, 9))!.verify).toEqual({ state: 'running', pipeline: '41' });
    expect((await item('AUTH-1')).item.links.filter((l) => l.rel === 'proof').map((l) => l.target)).toEqual([`commit:${REPO}@${LANDED}@2025-06-01T10:00:00.000Z`]);
    expect((await item('AUTH-1')).item.state).toBe('reported');
    expect((await notes(t.ctx, await item('AUTH-2'))).lines.join('\n')).toContain('pipeline 42 for commit f0f0f0f0 failed');
    expect((await t.ctx.db.query<{ sha: string; pipeline: boolean }>('select sha, pipeline from commit_checks order by sha')).map((r) => [r.sha, r.pipeline])).toEqual([[LANDED.slice(0, 9), true], [FAILED, false]]);

    // Verified: the pipeline is linked, and the item ships on the day it finished.
    pipeline = 'success';
    try {
      await run();
    } finally {
      pipeline = 'running';
    }
    const shipped = await item('AUTH-1');
    expect(shipped.item.links.map((l) => l.target)).toContain(`verified:${REPO}@41@2025-06-01T10:08:00.000Z@${LANDED}`);
    expect(shipped.item.state).toBe('shipped');
    expect(new Date(shipped.item.stateSince).toISOString()).toBe('2025-06-01T10:08:00.000Z');
    expect((await cardOf(t.ctx, p, shipped)).proof).toContain('1 pipeline passed release-damnit verify');
    expect((await linksOf(t.ctx, shipped)).join('\n')).toContain('pipeline 41 of gitlab.example.com/acme/platform/shop, which passed release-damnit verify for a0a0a0a0');
    // Its pipeline is not read again, and naming it again changes nothing.
    reads.length = 0;
    await run();
    expect(reads.some((u) => u.includes('/pipelines'))).toBe(false);
    expect((await link(t.ctx, p, 'AUTH-1', { rel: 'proof', target: `pipeline:${REPO}@${LANDED}` }, 'l3')).status).toBe('unchanged');
  });

  test('a verified pipeline is never named by hand, and a pipeline is only ever proof', async () => {
    const { t, p } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Typed' }, 'r1');
    const refused = (rel: string, target: string) => link(t.ctx, p, 'AUTH-1', { rel, target }, `${rel}${target}`).then(() => '', (e: Error) => e.message);
    expect(await refused('proof', `verified:${REPO}@41@2025-06-01T10:08:00.000Z@${LANDED}`)).toContain('never named by hand');
    expect(await refused('relates', `pipeline:${REPO}@${LANDED}`)).toContain('only ever proof');
  });
});
