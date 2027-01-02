/** A kind draws its delivery path, and proof walks it (VAN-3059); a commit names its item in any style and says when it is done. */
import { describe, expect, test } from 'bun:test';
import { world, type TestApp, type World } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { codeGap } from '../insights/detectors/code-gap.ts';
import { runDetectors } from '../insights/run.ts';
import { findItem } from './access.ts';
import { hold, move, put } from './write.ts';
import { runAction } from '../mcp/item-tools.ts';
import { reworkWorkspace } from './rework-passes.ts';

const EXPEDITED = `title: Shop roadmap
kind: { prefix: SHOP, name: Shop roadmap, base: delivery-expedited }
views: []
`;
const gated = (approver: string): string => `title: Checkout roadmap
kind: { prefix: CHK, name: Checkout roadmap, base: delivery-gated, roles: { approver: [${approver}] } }
views: []
`;
const TEAM = `title: Team work
kind: { prefix: TW, name: Team work, base: agentic-work }
views: []
`;
const SHOP = 'github.com/acme/shop';
const LIB = 'github.com/acme/money';
const sha = (c: string): string => c.repeat(40);

type Carry = { meets?: string[]; branches?: { name: string; at: string }[]; deployed?: { environment: string; at: string; revision: string }[]; release?: { tag: string; at: string } };
const commit = (c: string, at: string, work: string[], closes: string[] = [], carry: Carry = {}) => ({ sha: sha(c), at, title: `change ${c}`, files: [{ path: `src/${c}.ts` }], work, ...(closes.length ? { closes } : {}), ...carry });

const shop = (kinds: string[]) => async (t: TestApp) => {
  const me = await t.bearer('author', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of kinds) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const created = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
  return { me, ws: ws.slug, sourceId: created.body['id'] as string };
};
/** One world for each set of kinds a test asks for, seeded once. */
const shops = new Map<string, World<Awaited<ReturnType<ReturnType<typeof shop>>>>>();

async function seeded(kinds: string[]) {
  const id = kinds.join('\n');
  if (!shops.has(id)) shops.set(id, world(shop(kinds)));
  const t = await shops.get(id)!();
  const { me, ws, sourceId } = t.made;
  const batch = async (body: Record<string, unknown>): Promise<string[]> => {
    const res = await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], ...body }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
    const runs = await t.ctx.db.query<{ warnings: string[] }>('select warnings from source_runs where source_id = $1 order by finished_at desc limit 1', [sourceId]);
    return runs[0]?.warnings ?? [];
  };
  const push = (repository: string, commits: { sha: string }[]): Promise<string[]> => batch({ changes: [{ repository, branch: 'main', head: commits.at(-1)!.sha, commits }] });
  return { t, me, ws, push, batch };
}

describe('a commit names its item in any style', () => {
  test('only a key of a kind the hub has counts, and a closing word submits the item to the state that waits on proof', async () => {
    const { t, me, push } = await seeded([EXPEDITED]);
    await put(t.ctx, me.principal, { kind: 'SHOP', title: 'Prices answer from a cache' }, 'r1');
    const warnings = await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1', 'SHA-256', 'UTF-8', 'SHOP-99'], ['AUTH-1'])]);
    expect(warnings.filter((w) => w.includes('which no item has'))).toEqual([`commit ${SHOP}@aaaaaaaa names SHOP-99, which no item has`]);
    const item = (await findItem(t.ctx, me.principal, 'AUTH-1')).item;
    expect(item.state).toBe('delivery');
    expect(item.stateSince).toBe('2026-11-01T10:00:00.000Z');
    expect(item.submitted).toEqual({ userId: null, agentId: null, at: '2026-11-01T10:00:00.000Z' });
    await t.ctx.db.close();
  });
});

describe('an expedited path ships on a production deployment, or a release where nothing deploys', () => {
  test('in delivery waits until a production deployment carries every commit, and ships on that deployment\'s time', async () => {
    const { t, me, push, batch } = await seeded([EXPEDITED]);
    await put(t.ctx, me.principal, { kind: 'SHOP', title: 'Prices answer from a cache' }, 'r1');
    await batch({ deployments: [{ id: 'd1', repository: SHOP, environment: 'Production', sha: sha('a'), at: '2026-11-02T09:00:00Z' }] });
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1']), commit('b', '2026-11-01T11:00:00Z', ['AUTH-1'], ['AUTH-1'])]);
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.state).toBe('delivery');
    // A release carries both, but this repository deploys, so a release is not enough.
    const v1 = { tag: 'v1.0.0', at: '2026-11-01T12:00:00Z' };
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], [], { release: v1, deployed: [{ environment: 'production', at: '2026-11-02T09:00:00Z', revision: sha('a') }] }), commit('b', '2026-11-01T11:00:00Z', ['AUTH-1'], ['AUTH-1'], { release: v1 })]);
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.state).toBe('delivery');
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], [], { release: v1, deployed: [{ environment: 'production', at: '2026-11-02T09:00:00Z', revision: sha('a') }] }), commit('b', '2026-11-01T11:00:00Z', ['AUTH-1'], ['AUTH-1'], { release: v1, deployed: [{ environment: 'production', at: '2026-11-03T09:00:00Z', revision: sha('b') }] })]);
    const item = (await findItem(t.ctx, me.principal, 'AUTH-1')).item;
    expect(item.state).toBe('shipped');
    expect(item.stateSince).toBe('2026-11-03T09:00:00.000Z');
    await t.ctx.db.close();
  });

  test('a library with no deployments ships on its release tag', async () => {
    const { t, me, push } = await seeded([EXPEDITED]);
    await put(t.ctx, me.principal, { kind: 'SHOP', title: 'Money rounds to the cent' }, 'r1');
    await push(LIB, [commit('c', '2026-11-01T10:00:00Z', ['AUTH-1'], ['AUTH-1'], { release: { tag: 'v2.0.0', at: '2026-11-01T15:00:00Z' } })]);
    const item = (await findItem(t.ctx, me.principal, 'AUTH-1')).item;
    expect(item.state).toBe('shipped');
    expect(item.stateSince).toBe('2026-11-01T15:00:00.000Z');
    // Worked out again, twice, with no new commit, as the nightly review does: it stays shipped.
    await reworkWorkspace(t.ctx, me.principal.orgId, item.workspaceId);
    await reworkWorkspace(t.ctx, me.principal.orgId, item.workspaceId);
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item).toMatchObject({ state: 'shipped', stateSince: '2026-11-01T15:00:00.000Z' });
    // A new commit its release does not carry is follow-up proof, and never reopens it (VAN-3130).
    await push(LIB, [commit('c', '2026-11-01T10:00:00Z', ['AUTH-1'], ['AUTH-1'], { release: { tag: 'v2.0.0', at: '2026-11-01T15:00:00Z' } }), commit('d', '2026-11-02T10:00:00Z', ['AUTH-1'])]);
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.state).toBe('shipped');
    await t.ctx.db.close();
  });
});

describe('a gated path stops at its gate, and a send back is undone by new evidence', () => {
  test('test, an approver\'s approval, a send back, rework deployed to test, and a release branch', async () => {
    const { t, me, push } = await seeded([gated('bea@example.com')]);
    const bea = await t.bearer('bea');
    await put(t.ctx, me.principal, { kind: 'CHK', title: 'Checkout takes a gift card' }, 'r1');
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'])]);
    // A commit alone starts nothing; the person on it does (VAN-3136).
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.state).toBe('planned');
    await hold(t.ctx, me.principal, 'AUTH-1', 'me', 'h1');
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.state).toBe('building');
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'delivery', note: 'gift cards work' }, 'm1');
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.submitted?.userId).toBe(me.principal.userId);

    const inTest = { environment: 'test', at: '2026-11-02T09:00:00Z', revision: sha('a') };
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], [], { deployed: [inTest] })]);
    let item = (await findItem(t.ctx, me.principal, 'AUTH-1')).item;
    expect(item.state).toBe('test');
    expect(item.stateSince).toBe('2026-11-02T09:00:00.000Z');
    // A production deployment does not skip the gate.
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], [], { deployed: [inTest, { environment: 'production', at: '2026-11-02T10:00:00Z', revision: sha('a') }] })]);
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.state).toBe('test');

    // The approver sends it back; it stays in building until rework lands and reaches test.
    await move(t.ctx, bea.principal, 'AUTH-1', { to: 'building', note: 'the balance does not show' }, 'm2');
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.state).toBe('building');
    // Rework lands after the send back: a time just after now, which the fold never places later than the move itself.
    const later = (s: number): string => new Date(Date.now() + s * 1000).toISOString();
    const reworked = later(1);
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], [], { deployed: [inTest] }), commit('b', reworked, ['AUTH-1'])]);
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.state).toBe('building');
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], [], { deployed: [inTest] }), commit('b', reworked, ['AUTH-1'], [], { deployed: [{ environment: 'test', at: later(2), revision: sha('b') }] })]);
    item = (await findItem(t.ctx, me.principal, 'AUTH-1')).item;
    expect(item.state).toBe('test');

    // The approver passes it; a release branch carrying every commit ships it.
    await move(t.ctx, bea.principal, 'AUTH-1', { to: 'validated' }, 'm3');
    const branch = { name: 'release/1.0', at: later(3) };
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], [], { branches: [branch] }), commit('b', reworked, ['AUTH-1'], [], { branches: [branch] })]);
    item = (await findItem(t.ctx, me.principal, 'AUTH-1')).item;
    expect(item.state).toBe('shipped');
    expect(item.links.filter((l) => l.target.startsWith('branch:')).length).toBe(2);
    await t.ctx.db.close();
  });

  test('an approval the approver gave in the pipeline passes the gate, and one by someone outside the role does not', async () => {
    const { t, me, push, batch } = await seeded([gated('author@example.com')]);
    // Someone the hub knows who holds no role on the kind.
    await t.bearer('bea');
    // An apply to production the catalog records as a deployment, with who approved its run (VAN-3171 points 5 and 6).
    const done = (c: string): string => (c === 'a' ? '2026-11-03T09:00:00Z' : '2026-11-03T10:00:00Z');
    const apply = (c: string, by: string) => ({ id: `apply-${c}`, repository: SHOP, environment: 'prod', tier: 'production', sha: sha(c), at: done(c), approvals: [{ by, at: '2026-11-03T08:00:00Z' }] });
    const carried = (c: string) => ({ deployed: [{ environment: 'test', at: '2026-11-02T09:00:00Z', revision: sha(c) }, { environment: 'production', at: done(c), revision: sha(c) }] });
    await batch({ deployments: [apply('a', 'bea@example.com'), apply('b', 'Author@Example.com')] });
    // The batch found a new space, which starts with its Now and Next plans (VAN-3211), so each change takes the key its write answers.
    const keys: string[] = [];
    for (const c of ['a', 'b']) {
      const key = (await put(t.ctx, me.principal, { kind: 'CHK', title: `Checkout change ${c}` }, `r-${c}`)).key;
      keys.push(key);
      await push(SHOP, [commit(c, '2026-11-01T10:00:00Z', [key])]);
      await move(t.ctx, me.principal, key, { to: 'delivery', note: 'done' }, `m-${c}`);
      await push(SHOP, [commit(c, '2026-11-01T10:00:00Z', [key], [], carried(c))]);
    }
    expect((await findItem(t.ctx, me.principal, keys[0]!)).item.state).toBe('test');
    const item = (await findItem(t.ctx, me.principal, keys[1]!)).item;
    expect(item.state).toBe('shipped');
    const notes = await t.ctx.db.query<{ note: string }>("select data->>'note' as note from item_events where item_id = $1 and data->>'to' = 'validated'", [item.id]);
    expect(notes.map((n) => n.note)).toEqual(['It is live in test and production. author@example.com said yes to the release.']);
    await t.ctx.db.close();
  });

  test('an approver approves their own submission unless the space turns self approval off', async () => {
    const { t, me, push } = await seeded([gated('author@example.com')]);
    await put(t.ctx, me.principal, { kind: 'CHK', title: 'Checkout takes a gift card' }, 'r1');
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'])]);
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'delivery', note: 'done' }, 'm1');
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], [], { deployed: [{ environment: 'test', at: '2026-11-02T09:00:00Z', revision: sha('a') }] })]);
    const wsId = (await findItem(t.ctx, me.principal, 'AUTH-1')).item.workspaceId;
    await t.ctx.db.query(`update workspaces set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{approvals}', '{"self_approve": false}'::jsonb) where id = $1`, [wsId]);
    await expect(move(t.ctx, me.principal, 'AUTH-1', { to: 'validated' }, 'm2')).rejects.toThrow('the space turns self approval off');
    await t.ctx.db.query(`update workspaces set settings = settings - 'approvals' where id = $1`, [wsId]);
    expect((await move(t.ctx, me.principal, 'AUTH-1', { to: 'validated' }, 'm3')).line).toContain('validated');
    await t.ctx.db.close();
  });

  test('where the lane turns self approval off, the person who asked approves the agent\'s submission, and the approval takes the proof it needs in the same call', async () => {
    const PROVEN = `title: Checkout roadmap
kind:
  prefix: CHK
  name: Checkout roadmap
  base: roadmap-item
  roles: { approver: [author@example.com] }
  changes:
    states:
      - { id: delivery, text: In delivery, class: in-progress, after: building }
      - { id: test, text: In test, class: in-progress, evidence: [{ deployment: test }], after: delivery }
      - { id: validated, text: Validated, class: done, after: test }
    moves:
      - { from: building, to: delivery, label: report done, who: [author], needs: [note] }
      - { from: delivery, to: test, label: deployed to test, who: [proof] }
      - { from: test, to: validated, label: approve, who: [approver], approval: true, self_approve: false, needs: ['link:proof'] }
      - { from: test, to: building, label: send back, who: [approver], approval: true, self_approve: false, needs: [note] }
    leave_out:
      states: [planned, resting, aside, reported, shipped, dropped]
`;
    const { t, me, push } = await seeded([PROVEN]);
    const agent = { ...me.principal, agent: { id: 'agent-1', label: 'builder' } };
    await put(t.ctx, me.principal, { kind: 'CHK', title: 'Checkout takes a gift card' }, 'r1');
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'])]);
    await runAction(t.ctx, agent, { item: 'AUTH-1', move: 'delivery', note: 'gift cards work' });
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.submitted).toMatchObject({ userId: me.principal.userId, agentId: 'agent-1' });
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], [], { deployed: [{ environment: 'test', at: '2026-11-02T09:00:00Z', revision: sha('a') }] })]);
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.state).toBe('test');
    // The agent never approves its own submission; the person who asked does, with the proof the move needs linked first: the item verb runs a call's actions in order.
    await expect(runAction(t.ctx, agent, { item: 'AUTH-1', move: 'validated' })).rejects.toThrow('did not move');
    await put(t.ctx, me.principal, { kind: 'CHK', title: 'Test run of the gift card cases' }, 'r2');
    await runAction(t.ctx, me.principal, { item: 'AUTH-1', link: { rel: 'proof', target: 'AUTH-2' } });
    await runAction(t.ctx, me.principal, { item: 'AUTH-1', move: 'validated' });
    expect((await findItem(t.ctx, me.principal, 'AUTH-1')).item.state).toBe('validated');
    await t.ctx.db.close();
  });
});


describe('work live in production is done, whatever steps it skipped (VAN-3184)', () => {
  test('an item left in Shaping whose commit met its lines goes to Done once production carries it, and not before', async () => {
    const { t, me, push, batch } = await seeded([TEAM]);
    // The catalog shows the shop deploys, so a release alone is not live.
    await batch({ deployments: [{ id: 'd1', repository: SHOP, environment: 'Production', sha: sha('a'), at: '2026-11-02T09:00:00Z' }] });
    // The batch found a new space, which starts with its Now and Next plans (VAN-3211), so the item takes the key its write answers.
    const key = (await put(t.ctx, me.principal, { kind: 'TW', title: 'Prices answer from a cache', body: '## Done when\n\n- Prices answer from the cache.\n' }, 'r1')).key;
    const meets = [`${key}#1`];
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', [key], [], { meets, release: { tag: 'v1.0.0', at: '2026-11-01T12:00:00Z' } })]);
    expect((await findItem(t.ctx, me.principal, key)).item.state).toBe('shaping');
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', [key], [], { meets, release: { tag: 'v1.0.0', at: '2026-11-01T12:00:00Z' }, deployed: [{ environment: 'production', at: '2026-11-02T09:00:00Z', revision: sha('a') }] })]);
    const item = (await findItem(t.ctx, me.principal, key)).item;
    expect(item).toMatchObject({ state: 'done', stateSince: '2026-11-02T09:00:00.000Z' });
    const notes = await t.ctx.db.query<{ note: string }>("select data->>'note' as note from item_events where item_id = $1 and data->>'to' = 'done'", [item.id]);
    expect(notes[0]?.note).toStartWith('Finished. It went live in version 1.0. It went live before these steps: approve and pass.');
    await t.ctx.db.close();
  });
});

const SHOWS = EXPEDITED.replace('base: delivery-expedited', 'base: delivery-expedited, proof: shows');
const INSIGHTS = 'title: Shop insights\nkind: { prefix: INS, name: Shop insights, base: insight }\nviews: []\n';

describe('a kind whose proof only shows keeps its cards where people put them (VAN-3170)', () => {
  const v1 = { tag: 'v1.0.0', at: '2026-11-01T12:00:00Z' };
  const live = [{ environment: 'production', at: '2026-11-02T09:00:00Z', revision: sha('a') }];
  const setting = async (t: TestApp, headers: Record<string, string>, ws: string, proof: string, version?: string) => t.json(`/api/v1/kinds/${ws}:shop-roadmap/proof`, { method: 'PUT', headers, body: JSON.stringify({ proof, ...(version ? { expectedVersion: version } : {}) }) });
  const head = async (t: TestApp): Promise<string> => (await t.ctx.db.query<{ id: string }>("select d.head_version_id as id from documents d join item_kinds k on k.document_id = d.id where k.name = 'Shop roadmap'"))[0]!.id;

  test('a commit that closes it, a release, and a deployment are linked and move nothing, and the card says how far its code got', async () => {
    const { t, me, push, batch } = await seeded([SHOWS]);
    await put(t.ctx, me.principal, { kind: 'SHOP', title: 'Prices answer from a cache' }, 'r1');
    await batch({ deployments: [{ id: 'd1', repository: SHOP, environment: 'Production', sha: sha('a'), at: '2026-11-02T09:00:00Z' }] });
    const read = async () => (await findItem(t.ctx, me.principal, 'AUTH-1')).item;
    const code = async () => ((await t.json('/api/v1/items/AUTH-1', { headers: me.headers })).body as { card: { code?: { text: string; gap?: string } } }).card.code;
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], ['AUTH-1'])]);
    expect([(await read()).state, (await code())?.text]).toEqual(['planned', 'Landed']);
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], ['AUTH-1'], { release: v1 })]);
    await push(SHOP, [commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], ['AUTH-1'], { release: v1, deployed: live })]);
    await reworkWorkspace(t.ctx, me.principal.orgId, (await read()).workspaceId);
    const item = await read();
    expect(item).toMatchObject({ state: 'planned', submitted: null, reached: { stage: 'shipped', class: 'done', closed: true } });
    expect(item.links.filter((l) => l.rel === 'proof').length).toBeGreaterThan(0);
    expect(await code()).toMatchObject({ text: 'Shipped', gap: 'behind' });
    expect(await t.ctx.db.query("select 1 as x from item_events where item_id = $1 and type = 'moved'", [item.id])).toEqual([]);
    // The gap blocks nothing: a person walks the card to the end, and it then agrees with its code.
    for (const to of ['building', 'delivery', 'shipped']) await move(t.ctx, me.principal, 'AUTH-1', { to, note: 'by hand' }, `m-${to}`);
    expect((await read()).state).toBe('shipped');
    expect((await code())?.gap).toBeUndefined();
    await t.ctx.db.close();
  });

  test('cards behind and ahead of their code raise one insight for the space, once a person had time to move them, and it ends when they agree', async () => {
    const { t, me, push } = await seeded([SHOWS, INSIGHTS]);
    const at = new Date().toISOString();
    for (const n of [1, 2, 3]) await put(t.ctx, me.principal, { kind: 'SHOP', title: `Prices answer faster, part ${n}` }, `r${n}`);
    // The first card's code is released and nobody moved it; the second is called shipped with its code only landed; the third agrees.
    await push(LIB, [commit('a', at, ['AUTH-1'], ['AUTH-1'], { release: { tag: 'v1.0.0', at } }), commit('b', at, ['AUTH-2']), commit('c', at, ['AUTH-3'], ['AUTH-3'], { release: { tag: 'v1.0.0', at } })]);
    for (const key of ['AUTH-2', 'AUTH-3']) for (const to of ['building', 'delivery', 'shipped']) await move(t.ctx, me.principal, key, { to, note: 'by hand' }, `${key}-${to}`);
    const scan = (days: number) => runDetectors(t.ctx, me.principal.orgId, 'net', [codeGap], new Date(Date.now() + days * 86_400_000));
    expect((await scan(0)).raised).toEqual([]);
    expect((await scan(8)).raised).toHaveLength(1);
    expect((await scan(9)).raised).toEqual([]);
    const card = (await t.ctx.db.query<{ id: string; title: string }>("select i.id, i.title from items i where i.labels ->> 'detector' = 'code-gap'"))[0]!;
    expect(card.title).toBe('2 items in author do not match their code');
    await move(t.ctx, me.principal, 'AUTH-2', { to: 'building', note: 'its release is not cut' }, 'back');
    for (const to of ['building', 'delivery', 'shipped']) await move(t.ctx, me.principal, 'AUTH-1', { to, note: 'by hand' }, `one-${to}`);
    await scan(10);
    expect((await t.ctx.db.query<{ class: string }>('select class from items where id = $1', [card.id]))[0]!.class).not.toBe('not-started');
    await t.ctx.db.close();
  });

  test('turning moving on moves nothing for what landed before, and the next proof moves the item from where it stands', async () => {
    const { t, me, ws, push } = await seeded([SHOWS]);
    const bea = await t.bearer('bea');
    await put(t.ctx, me.principal, { kind: 'SHOP', title: 'Prices answer from a cache' }, 'r1');
    const landed = commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], ['AUTH-1'], { release: v1 });
    await push(LIB, [landed]);
    const read = async () => (await findItem(t.ctx, me.principal, 'AUTH-1')).item;
    expect((await setting(t, bea.headers, ws, 'moves', await head(t))).status).toBeGreaterThanOrEqual(403);
    expect((await setting(t, me.headers, ws, 'moves')).status).toBe(422);
    expect((await setting(t, me.headers, ws, 'moves', await head(t))).status).toBe(200);
    await createWorker(t.ctx).drain();
    await reworkWorkspace(t.ctx, me.principal.orgId, (await read()).workspaceId);
    expect((await read()).state).toBe('planned');
    const later = new Date(Date.now() + 60_000).toISOString();
    await push(LIB, [landed, commit('b', later, ['AUTH-1'], ['AUTH-1'], { release: { tag: 'v1.1.0', at: later } })]);
    expect((await read()).state).toBe('shipped');
    await t.ctx.db.close();
  });
});
