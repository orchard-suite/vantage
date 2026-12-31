/** The cutover that moves a Jira mirror's work into its team's own space and archives the mirror (VAN-3209). */
import { describe, expect, test } from 'bun:test';
import type { Ticket, TrackerSetup } from '@vantage/connectors';
import { agent } from '../mcp/testing.ts';
import { createWorker } from '../worker/loop.ts';
import type { JobLog } from '../worker/jobs.ts';
import type { Db } from '../db/db.ts';
import { runFold } from './mirror-fold.ts';
import { finishCopy } from './mirror-once.ts';
import { applyTrackerSetup } from './mirror-setup.ts';
import { sourceById } from './repo.ts';
import type { FoldPlan } from './fold-plan.ts';
import { world } from '../testing.ts';
import { f, madeShop, pushes, SHA, ticket, who, type Mirrored } from './mirror-kit.ts';

let n = 0;
const keyed = (h: Record<string, string>): Record<string, string> => ({ ...h, 'idempotency-key': `f${++n}` });

const TICKETS: Ticket[] = [
  ticket('SHOP-1', { title: 'Open the shop', comments: [{ id: 'c1', author: { login: 'acct-bob', name: 'Bob' }, at: '2026-01-03T00:00:00.000Z', text: 'Started.' }], attachments: [{ id: 'att1', name: 'shot.png', url: 'https://example.atlassian.net/att1', contentType: 'image/png', sha256: SHA }] }),
  ticket('SHOP-2', { title: 'Stock the shelves', links: [{ type: 'subtask-of', key: 'SHOP-1' }, { type: 'depends-on', key: 'SHOP-3' }], fields: { 'Issue Type': f('Task'), Status: f('In Progress'), Assignee: who('acct-bob'), Priority: f('Medium') } }),
  ticket('SHOP-3', { title: 'Paint the sign', fields: { 'Issue Type': f('Task'), Status: f('Done'), Priority: f('High') } }),
];
const SETUP: TrackerSetup = {
  statuses: [{ id: '1', name: 'To Do', class: 'not-started', types: ['Task'] }, { id: '2', name: 'In Progress', class: 'in-progress', types: ['Task'] }, { id: '3', name: 'Done', class: 'done', types: ['Task'] }],
  boards: [{ id: '7', name: 'Shop floor', type: 'kanban', columns: [{ name: 'Waiting', statuses: ['1'] }, { name: 'Now', statuses: ['2'] }, { name: 'Finished', statuses: ['3'] }] }],
  fields: [],
} as unknown as TrackerSetup;

/** Opens the mirror to its owner for a moment, as if they had made these things before it mirrored. */
async function unlocked(m: Mirrored, run: () => Promise<void>): Promise<void> {
  await m.t.ctx.db.query('update workspace_mirrors set live = false where workspace_id = $1', [m.workspaceId]);
  await run();
  await m.t.ctx.db.query('update workspace_mirrors set live = true where workspace_id = $1', [m.workspaceId]);
}

async function send(m: Mirrored, method: string, path: string, body?: unknown, status = 200) {
  const r = await m.t.json(`/api/v1${path}`, { method, headers: keyed(m.ada.headers), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  expect([path, r.status, r.status < 300 ? '' : r.body]).toEqual([path, status, r.status < 300 ? '' : expect.anything()]);
  return r.body;
}

const DECISION = { title: 'Orders go through one API', category: 2, decidedOn: '2026-11-01', updatedOn: '2026-11-01', deciders: ['ada@example.com'], context: 'Two writers drift.', decision: 'One API writes orders.', consequences: '### Benefits\n\nOne writer.\n\n### Costs\n\nOne hop.', alternatives: [{ option: 'Shared database', rejected: 'Two writers drift.' }] };
const page = (title: string) => `title: ${title}\nnodes: [{ name: Till, type: api }]\nviews: []\n`;

/** A mirror with work, a board, and what its team made in it, beside a space with work and a page of its own. */
const shop = world(async (t) => {
  const made = await madeShop(t);
  const m = { t, ...made, push: pushes(t) };
  const { db } = t.ctx;
  const source = (await sourceById(db, 'jm1'))!;
  await m.push(TICKETS);
  await applyTrackerSetup(m.t.ctx, source, SETUP);
  await m.push(TICKETS);
  await unlocked(m, async () => {
    await send(m, 'POST', `/workspaces/${m.mirror}/documents`, { yaml: page('Floor plan') }, 201);
    await send(m, 'POST', '/dashboards', { name: 'Launch', workspace: m.mirror, widgets: [] });
    await send(m, 'PUT', '/queries/shelves', { name: 'Shelves', query: `kind: ${m.mirror}/work/shop state: open`, space: m.mirror }, 201);
    await send(m, 'POST', `/workspaces/${m.mirror}/registries`, { prefix: 'ARC', name: 'Architecture' }, 201);
    await send(m, 'POST', '/registries/ARC/decisions', DECISION, 201);
  });
  await send(m, 'POST', `/workspaces/${m.native}/documents`, { yaml: page('Floor plan') }, 201);
  await send(m, 'POST', `/workspaces/${m.native}/documents`, { yaml: 'title: Chores\nkind: { name: Chores, base: work-item }\nviews: []\n' }, 201);
  await send(m, 'PUT', '/items', { kind: `${m.native}/chores`, title: 'Sweep the floor' }, 201);
  return made;
});

async function moving() {
  const t = await shop();
  const m = { t, ...t.made, push: pushes(t) };
  const { db } = t.ctx;
  const plan = async () => (await send(m, 'GET', `/workspaces/${m.mirror}/mirror/cutover`)) as { plan: FoldPlan; text: string };
  /** Every row of the hub that says where work is, to show that a read wrote none. */
  const all = async () => JSON.stringify(await db.query('select id, key, workspace_id, revision from item_rows order by id')) + JSON.stringify(await db.query('select * from workspace_mirrors')) + JSON.stringify(await db.query('select id, slug, workspace_id from documents order by id')) + JSON.stringify(await db.query('select count(*) from jobs')) + JSON.stringify(await db.query('select id, series_id, settings from workspaces order by id'));
  /** What an item is, without the place it is at: each with its history from before the move. */
  const items = async (refs = TICKETS.map((t) => t.key)) => {
    const out = [];
    for (const ref of refs) {
      const i = (await db.query<{ id: string; row: Record<string, unknown> }>('select id, to_jsonb(i) as row from item_rows i where ref = $1', [ref]))[0]!;
      const events = await db.query<{ type: string }>('select position, type, data, at, actor_id from item_events where item_id = $1 order by position', [i.id]);
      out.push({ ref, row: i.row, events });
    }
    return out;
  };
  const move = async () => {
    const r = await m.t.json(`/api/v1/workspaces/${m.mirror}/mirror`, { method: 'DELETE', headers: m.ada.headers });
    await createWorker(m.t.ctx).drain();
    const stopped = (await db.query<{ fold_error: string | null }>('select fold_error from workspace_mirrors where workspace_id = $1', [m.workspaceId]))[0]!.fold_error;
    return { ...r, stopped };
  };
  return { ...m, db, plan, all, items, move };
}

describe('a team that leaves Jira moves its tickets into its own space (VAN-3209)', () => {
  test('its owner reads each new key and what stands in the way first, and the read writes nothing', async () => {
    const m = await moving();
    const before = await m.all();
    const { plan, text } = await m.plan();
    expect(plan).toMatchObject({
      into: { slug: 'shop' },
      items: [{ from: 'SHOP-1', to: 'SHOPA-2' }, { from: 'SHOP-2', to: 'SHOPA-3' }, { from: 'SHOP-3', to: 'SHOPA-4' }],
      types: [{ from: 'shop-jira/shop', to: 'shop/shop' }],
      documents: [{ from: 'shop-jira/shop', to: 'shop/shop' }, { from: 'shop-jira/floor-plan', to: 'shop/shop-jira-floor-plan' }],
      merges: [],
      dashboards: [{ from: 'launch', to: 'launch' }],
      boards: 1,
      queries: 1,
      registries: ['ARC'],
      blocks: [],
    });
    const a = await agent(m.t, m.ada.headers);
    expect(await a.call('vantage_workspaces', { action: 'cutover', slug: m.mirror, dryRun: true })).toContain(text);
    expect(await m.all()).toBe(before);
    // Someone who does not write the team's space moves nothing into it, and a space that takes no writes takes no work.
    await send(m, 'PUT', `/workspaces/${m.mirror}/members`, { members: [{ who: 'bob@example.com', role: 'viewer' }] });
    expect((await m.plan()).plan.readers).toEqual(['bob@example.com']);
    await send(m, 'PUT', `/workspaces/${m.native}/read-only`, { on: true }, 204);
    const held = await m.move();
    expect(held.status).toBe(409);
    expect(String(held.body['error'])).toContain('shop is read-only');
    expect((await m.db.query('select 1 from workspace_mirrors where live and folding_at is null')).length).toBe(1);
  });

  test('one press moves every item with its Jira key, notes, files, links, and history, and what the team set up beside them', async () => {
    const m = await moving();
    const was = await m.items();
    const r = await m.move();
    expect([r.status, r.stopped, r.body['into']]).toEqual([202, null, 'shop']);
    const now = await m.items();
    for (const [i, w] of was.entries()) {
      expect(now[i]!.events.slice(0, w.events.length)).toEqual(w.events);
      expect(now[i]!.events.slice(w.events.length)).toMatchObject([{ type: 'renumbered', data: { from: w.row['key'], key: `SHOPA-${i + 2}` } }]);
      // Nothing else of it changes: only its number, its place, and what is worked out from them.
      const at = ['key', 'number', 'series_id', 'workspace_id', 'events', 'position', 'search', 'updated_at'];
      const rest = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([k]) => !at.includes(k)));
      expect(rest(now[i]!.row)).toEqual(rest(w.row));
      // Its old key, which is its Jira key, still finds it.
      expect(await send(m, 'GET', `/items/${w.ref}`)).toMatchObject({ card: { key: `SHOPA-${i + 2}`, title: w.row['title'], ref: w.ref } });
    }
    // Work filed next goes on from there.
    expect(await send(m, 'PUT', '/items', { kind: 'shop/shop', title: 'Hang the sign' }, 201)).toMatchObject({ key: 'SHOPA-5' });
    const boards = (await m.db.query<{ b: Record<string, { name: string; columns?: unknown[] }[]> }>("select settings -> 'boards' as b from workspaces where slug = 'shop'"))[0]!.b;
    expect(boards['shop/shop']).toMatchObject([{ name: 'Shop floor' }]);
    expect(boards['shop/shop']![0]!.columns).toHaveLength(3);
    expect(await m.db.query("select d.slug, w.slug as space from dashboards d join workspaces w on w.id = d.workspace_id")).toEqual([{ slug: 'launch', space: 'shop' }]);
    expect(await m.db.query("select q.text, w.slug as space from saved_queries q join workspaces w on w.id = q.workspace_id where q.slug = 'shelves'")).toEqual([{ text: 'kind: shop/work/shop state: open', space: 'shop' }]);
    expect(await m.db.query("select w.slug from decision_registries r join workspaces w on w.id = r.workspace_id where r.prefix = 'ARC'")).toEqual([{ slug: 'shop' }]);
    expect(await m.db.query("select disabled_at is not null as archived, (select slug from workspaces x where x.id = w.folded_into) as into, (select count(*)::int from item_rows i where i.workspace_id = w.id) as items from workspaces w where slug = 'shop-jira'")).toEqual([{ archived: true, into: 'shop', items: 0 }]);
  });

  test('every address the mirror had opens the same thing in the team\'s space, for a browser, the API, and an agent', async () => {
    const m = await moving();
    await m.move();
    const opens = async (path: string): Promise<string> => {
      let at = path;
      for (let hop = 0; hop < 5; hop++) {
        const r = await m.t.app.request(at, { headers: { ...m.ada.headers, accept: 'text/html' } });
        if (r.status === 200) return at;
        const to = r.headers.get('location');
        if (!to) return `${r.status} at ${at}`;
        at = to.replace(/^https?:\/\/[^/]+/, '');
      }
      return `never at ${at}`;
    };
    expect(await opens('/w/shop-jira')).toBe('/w/shop');
    expect(await opens('/w/shop-jira?tab=work&kind=shop')).toContain('query=kind%3A+shop%2Fshop+');
    expect(await opens('/w/shop-jira/work/SHOP-1')).toBe('/w/shop/work/SHOPA-2');
    expect(await opens('/w/shop-jira/floor-plan')).toBe('/w/shop/shop-jira-floor-plan');
    expect(await opens('/w/shop-jira/dashboards/launch')).toBe('/w/shop/dashboards/launch');
    expect(await opens('/w/shop-jira/decisions/ARC-2001')).toBe('/w/shop/decisions/ARC-2001');
    expect(await opens('/settings/spaces/shop-jira')).toBe('/settings/spaces/shop');
    // The API answers the same thing there, and a write says where to make it.
    const follow = async (path: string) => {
      const r = await m.t.app.request(`/api/v1${path}`, { headers: m.ada.headers });
      return r.status === 307 ? r.headers.get('location') : r.status;
    };
    expect(await follow('/workspaces/shop-jira')).toBe('/api/v1/workspaces/shop');
    expect(await follow('/workspaces/shop-jira/documents/floor-plan')).toBe(200);
    const write = await m.t.json('/api/v1/workspaces/shop-jira/documents', { method: 'POST', headers: m.ada.headers, body: JSON.stringify({ yaml: page('Late') }) });
    expect([write.status, String(write.body['error'])]).toEqual([410, expect.stringContaining('Name shop instead')]);
    const a = await agent(m.t, m.ada.headers);
    expect(await a.call('vantage_outline', { address: 'shop-jira' })).toBe(await a.call('vantage_outline', { address: 'shop' }));
    expect(await a.call('vantage_read', { addresses: ['SHOP-2'] })).toContain('SHOPA-3');
    expect(await a.call('vantage_find', { query: 'shelves' })).toContain('SHOPA-3');
    expect(await a.call('vantage_read', { addresses: ['shop-jira/floor-plan'] })).toContain('Floor plan');
    expect(await a.call('vantage_read', { addresses: ['shop-jira/dashboards/launch'] })).toContain('Launch');
    for (const q of ['kind: shop-jira/work/shop', 'workspace: shop-jira']) expect(((await send(m, 'GET', `/items?query=${encodeURIComponent(q)}`))['rows'] as { key: string }[]).map((i) => i.key).sort()).toEqual(['SHOPA-2', 'SHOPA-3', 'SHOPA-4']);
  });

  test('a move that stops after any step goes on from there and moves nothing twice', async () => {
    const m = await moving();
    await send(m, 'DELETE', `/workspaces/${m.mirror}/mirror`, undefined, 202);
    await m.db.query("update jobs set state = 'done' where kind = 'mirror-fold'");
    let runs = 0;
    for (let done = false; !done; runs++) {
      expect(runs).toBeLessThan(60);
      // Each run is cut off after two writes, wherever that leaves it.
      let writes = 0;
      const db = new Proxy(m.db, {
        get: (t, k) => (k === 'transaction' ? (fn: (tx: Db) => Promise<unknown>) => (++writes > 2 + Math.floor(runs / 4) ? Promise.reject(new Error('cut off')) : t.transaction(fn)) : Reflect.get(t, k, t)),
      });
      const run = runFold({ ...m.t.ctx, db }, { workspaceId: m.workspaceId }, { add: () => undefined } as unknown as JobLog);
      done = await run.then((r) => r === 'moved', (e: Error) => (expect(e.message).toContain('cut off'), false));
      // Until it ends nobody writes there, and nothing says it is over.
      if (!done) expect(await m.db.query("select w.disabled_at, w.folded_into, m.live from workspaces w join workspace_mirrors m on m.workspace_id = w.id where w.id = $1", [m.workspaceId])).toEqual([{ disabled_at: null, folded_into: null, live: true }]);
    }
    expect(runs).toBeGreaterThan(3);
    expect((await m.items()).map((i) => [i.row['key'], i.events.filter((e) => e.type === 'renumbered').length])).toEqual([['SHOPA-2', 1], ['SHOPA-3', 1], ['SHOPA-4', 1]]);
    expect(await m.db.query("select slug from documents d where d.workspace_id = (select id from workspaces where slug = 'shop') order by slug")).toEqual([{ slug: 'chores' }, { slug: 'floor-plan' }, { slug: 'shop' }, { slug: 'shop-jira-floor-plan' }]);
    const boards = (await m.db.query<{ b: Record<string, unknown[]> }>("select settings -> 'boards' as b from workspaces where slug = 'shop'"))[0]!.b;
    expect(boards['shop/shop']).toHaveLength(1);
  });

  test('a one-time copy ends the same way, for whoever started it, and a move not begun is called off with its space', async () => {
    const m = await moving();
    await m.db.query("update workspace_mirrors set once = 'archive', read_all = false where workspace_id = $1", [m.workspaceId]);
    const finish = () => finishCopy(m.t.ctx, { sourceId: 'jm1', after: new Date().toISOString(), observed: null, full: true }, { add: () => undefined } as unknown as JobLog);
    expect(await finish()).toBe('finished');
    // Nothing moved yet: taking its space away calls the move off, and the copy stays a live mirror.
    await send(m, 'PUT', `/workspaces/${m.mirror}/sister`, { sister: null }, 204);
    await createWorker(m.t.ctx).drain();
    expect(await m.db.query('select live, folding_at from workspace_mirrors')).toEqual([{ live: true, folding_at: null }]);
    await send(m, 'PUT', `/workspaces/${m.mirror}/sister`, { sister: m.native }, 204);
    expect(await finish()).toBe('finished');
    await createWorker(m.t.ctx).drain();
    expect((await m.items()).map((i) => i.row['key'])).toEqual(['SHOPA-2', 'SHOPA-3', 'SHOPA-4']);
    expect(await m.db.query("select disabled_at is not null as archived from workspaces where slug = 'shop-jira'")).toEqual([{ archived: true }]);
  });
});
