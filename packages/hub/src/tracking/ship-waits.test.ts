/** An item waits on a commit's release or its pipeline, in any repository the hub reads, and the session that waited goes on when it ends, well or not. */
import { describe, expect, test } from 'bun:test';
import { gitConnector, GitConfigSchema, memoryLogger, type Batch, type Connector, type FetchLike, type Ship } from '@vantage/connectors';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { findItem } from './access.ts';
import { claim } from './work.ts';
import { hasFact } from './facts.ts';
import { itemOutline } from '../text/items.ts';
import { shipsNet, shipStand } from './ship-waits.ts';
import { listenerBeat } from './wake.ts';
import { link, move, put, release } from './write.ts';
import { beat } from './liveness.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: roadmap-item }\nviews: []\n';
const REPO = 'git.example.com/acme/shop';
const hex = (c: string): string => c.repeat(40);
/** The builder's commit, brought in by the merge M, whose pipeline cuts the release tagged at T. */
const [C, M, T] = [hex('c'), hex('d'), hex('e')];

/** A forge where M landed C on main: its pipeline and the tag stand as the test sets them. */
function forge() {
  const at = { pipeline: 'running', tag: false };
  const fetch: FetchLike = async (input) => {
    const url = String(input);
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    const day = (n: number): string => `2026-01-0${n}T10:00:00.000Z`;
    if (url.endsWith('projects/acme%2Fshop')) return json({ default_branch: 'main' });
    if (url.includes('repository/tags?')) return json(at.tag ? [{ name: 'v1.2.0', commit: { id: T } }] : []);
    if (url.includes('repository/branches')) return json([]);
    if (url.includes('repository/commits?ref_name=main')) return json([...(at.tag ? [{ id: T, message: 'chore: release', committed_date: day(3) }] : []), { id: M, message: 'Merge', committed_date: day(2) }, { id: C, message: 'feat: work', committed_date: day(1) }]);
    if (url.includes(`pipelines?sha=${M}`)) return json([{ id: 7, status: at.pipeline, ref: 'main', web_url: 'https://git.example.com/acme/shop/-/pipelines/7', updated_at: new Date().toISOString() }]);
    if (url.includes('pipelines?sha=')) return json([]);
    if (url.includes('pipelines/7/jobs')) return json([{ id: 1, name: 'test', status: at.pipeline }]);
    if (url.includes('merge_base')) return json({ id: C });
    const commit = /repository\/commits\/([0-9a-f]+)(\/[a-z_]+)?/.exec(url);
    const full = [C, M, T].find((s) => commit && s.startsWith(commit[1]!));
    if (!commit || !full) return json({ message: '404 Not Found' }, 404);
    if (commit[2] === '/refs') return json(url.includes('type=tag') ? (at.tag ? [{ type: 'tag', name: 'v1.2.0' }] : []) : [{ type: 'branch', name: 'main' }]);
    if (commit[2]) return json([]);
    return json({ id: full, message: 'a change', committed_date: day(full === C ? 1 : full === M ? 2 : 3) });
  };
  return { at, fetch };
}

const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const source = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Code', slug: 'code', connector: 'git', config: { forge: 'gitlab', url: 'https://git.example.com/api/v4', repositories: ['acme/shop'] }, clientId: 'c-git' }) });
  const sourceId = source.body['id'] as string;
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Sell cards at the till', owner: 'me' }, 'p1');
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  return { ada, sourceId, agent: { id: agent.id } };
}, { connectors: [gitConnector as Connector] });

async function waiting(target: string) {
  const f = forge();
  const t = await shop();
  const p: Principal = { ...t.made.ada.principal, agent: { id: t.made.agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-1' };
  await beat(t.ctx, p, undefined, { machine: 'laptop-1', app: 't3', thread: 'thread-1' });
  const key = 'ADA-1';
  await claim(t.ctx, p, key, undefined, 'c1');
  const said = await link(t.ctx, p, key, { rel: 'waits-on', target }, 'l1');
  await release(t.ctx, p, key, undefined, 'r1');
  /** A run of the connector, with the settings the hub serves it. */
  const work = async () => {
    const headers = await t.connector('c-git');
    const served = GitConfigSchema.parse((await t.json(`/api/v1/connector/${t.made.sourceId}`, { headers })).body['config']);
    const batches: Batch[] = [];
    for await (const b of gitConnector.discover({ config: served, secrets: async () => '', log: memoryLogger(), now: () => new Date(), signal: new AbortController().signal, fetch: f.fetch })) batches.push(b);
    expect((await t.json(`/api/v1/connector/${t.made.sourceId}/batches`, { method: 'POST', headers, body: JSON.stringify({ partial: true, entities: [], changes: batches.flatMap((b) => b.changes ?? []) }) })).status).toBe(202);
    await createWorker(t.ctx).drain();
  };
  const events = async () => (await t.ctx.db.query<{ type: string; data: Record<string, unknown> }>("select e.type, e.data from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type in ('waited', 'woke', 'asked') order by e.position", [key])).map((e) => ({ type: e.type, ...e.data }));
  return { t, p, key, f, said, work, events, blocked: async () => hasFact(t.ctx.db, (await findItem(t.ctx, p, key)).item.id, 'blocked') };
}

describe('a wait on a release or a pipeline', () => {
  test('a builder that waits on the release of its commit is woken in its own session when the release that carries it is out, though a merge landed it', async () => {
    const w = await waiting(`release:${REPO}@${C.slice(0, 12)}`);
    await w.work();
    expect(await w.blocked()).toBe(true);
    expect(await itemOutline(w.t.ctx, w.p, w.key)).toContain('the release of shop@cccccccc (its pipeline is running)');
    w.f.at.pipeline = 'success';
    w.f.at.tag = true;
    await w.work();
    expect(await w.blocked()).toBe(false);
    expect(await w.events()).toMatchObject([
      { type: 'waited', state: 'released', well: true },
      { type: 'woke', run: 'run-1', how: 'the release of shop@cccccccc came out: v1.2.0 carries it.' },
    ]);
  });

  test('an item reported done before its release is out is still followed: the release is read, and the session that waited is woken and handed to its machine', async () => {
    const w = await waiting(`release:${REPO}@${C}`);
    const { principal } = w.t.made.ada;
    await move(w.t.ctx, principal, w.key, { to: 'reported', note: 'Built; its release is on its way.' }, 'm1');
    await w.work();
    expect(await w.events()).toEqual([]);
    w.f.at.pipeline = 'success';
    w.f.at.tag = true;
    await w.work();
    expect(await w.events()).toMatchObject([{ type: 'waited', state: 'released', well: true }, { type: 'woke', run: 'run-1' }]);
    expect(await listenerBeat(w.t.ctx.db, { orgId: principal.orgId, userId: principal.userId, machine: 'laptop-1', apps: ['t3'] })).toMatchObject([{ item: w.key, run: 'run-1' }]);
  });

  test('a pipeline that fails ends the wait too: its builder hears which job broke, nobody asks the owner, and the same wait can be linked again', async () => {
    const target = `pipeline:${REPO}@${C}`;
    const w = await waiting(target);
    w.f.at.pipeline = 'failed';
    await w.work();
    const said = await w.events();
    expect(said.map((e) => e.type)).toEqual(['waited', 'woke']);
    expect(String((said[1] as Record<string, unknown>)['how'])).toContain('the pipeline of shop@cccccccc failed: pipeline main, run 7, failed, in test');
    w.f.at.pipeline = 'running';
    await claim(w.t.ctx, w.p, w.key, undefined, 'c2');
    await link(w.t.ctx, w.p, w.key, { rel: 'waits-on', target }, 'l2');
    expect(await w.blocked()).toBe(true);
  });

  test('a repository no connector reads is refused with why, and a wait whose connector is gone ends with why', async () => {
    const w = await waiting(`release:${REPO}@${C}`);
    await expect(link(w.t.ctx, w.p, w.key, { rel: 'waits-on', target: `release:git.example.com/acme/till@${C}` }, 'l3')).rejects.toThrow('no git connector that runs reads git.example.com/acme/till');
    await expect(link(w.t.ctx, w.p, w.key, { rel: 'relates', target: `pipeline:${REPO}@${C}` }, 'l4')).rejects.toThrow('is proof, or waited on');
    await w.t.ctx.db.query('delete from sources');
    expect(await shipsNet(w.t.ctx, w.p.orgId)).toBe(1);
    expect(await w.events()).toMatchObject([{ type: 'waited', state: 'gone', well: false, reason: expect.stringContaining('any more') }, { type: 'woke' }]);
  });

  test('no wait is left that nothing would end', () => {
    const now = new Date('2026-01-02T12:00:00.000Z');
    const ago = (minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString();
    const at = (what: 'release' | 'pipeline', s: Omit<Ship, 'sha'>, asked = 5) => shipStand(what, { sha: C, ...s }, new Date(ago(asked)), now);
    const landed = { sha: M, at: ago(500) };
    const run = (state: 'running' | 'passed' | 'failed' | 'cancelled', minutes: number) => ({ id: '7', state, at: ago(minutes) });
    // A pipeline that never started, and one that passed and cut no release.
    expect(at('pipeline', { landed }, 5)).toMatchObject({ open: expect.any(String) });
    expect(at('pipeline', { landed }, 61)).toMatchObject({ ended: 'gone' });
    expect(at('release', { landed, releases: true, pipeline: run('passed', 5) })).toMatchObject({ open: expect.any(String) });
    expect(at('release', { landed, releases: true, pipeline: run('passed', 90) })).toMatchObject({ ended: 'gone', well: false });
    // Stopped by a newer landing whose pipeline carries it: the release still comes.
    expect(at('release', { landed, releases: true, pipeline: run('cancelled', 5), newest: { id: '8', state: 'running' } })).toMatchObject({ open: 'its pipeline is running' });
    expect(at('release', { landed, releases: true, pipeline: run('cancelled', 5) })).toMatchObject({ ended: 'cancelled', well: false });
    expect(at('release', { landed })).toMatchObject({ ended: 'gone', reason: expect.stringContaining('its pipeline instead') });
    expect(at('pipeline', { refused: 'no such commit' })).toMatchObject({ ended: 'gone', reason: 'no such commit' });
  });
});
