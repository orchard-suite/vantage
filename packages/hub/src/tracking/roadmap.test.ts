import { describe, expect, test } from 'bun:test';
import { testApp, workPage } from '../testing.ts';
import { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { get } from './read.ts';
import { hold, link, move, put } from './write.ts';
import { reworkDocument, reworkSource } from './worked.ts';
import { importRoadmap, parseRoadmap } from './import.ts';
import { kindOutline } from '../text/items.ts';
import { roadmapOf } from './roadmap-view.ts';

/** A roadmap item's cost seen in use, which the gate into now asks for (ORC-0072). */
const SEEN = '## Seen in use\n\nA buyer waited on the prices.\n';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const PLAN = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item, parts: [SW] }
views: []
`;
const SYSTEM = `title: Shop
nodes:
  - { id: cache, name: Price cache, type: database, bind: "kubectl:deployment:shop/cache" }
  - { id: api, name: Shop API, type: api }
relations:
  - { from: api, to: cache, label: reads }
views:
  - { id: context, title: Context, include: { tags: [] } }
`;

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, PLAN, SYSTEM]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  return { t, p: me.principal, ws };
}

const stateOf = async (t: Awaited<ReturnType<typeof seeded>>, key: string): Promise<string> => (await findItem(t.t.ctx, t.p, key)).item.state;

describe('a kind says which kinds take it as a part', () => {
  test('the work kind names the roadmap that lists it, so a planner climbs from a program to the plan above it', async () => {
    const { t, p } = await seeded();
    expect(await kindOutline(t.ctx, p, 'SW', undefined)).toContain('part of: author/work/platform-roadmap');
    expect(await kindOutline(t.ctx, p, 'PLAN', undefined)).not.toContain('part of:');
  });
});

describe('roadmap items work out their state from proof', () => {
  test('parts move a roadmap item through building to shipped, as events the hub makes, and never back', async () => {
    const s = await seeded();
    const { t, p } = s;
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'me', body: SEEN, labels: { horizon: 'now' } }, 'r1');
    await put(t.ctx, p, { kind: 'SW', title: 'Cache the price list', parent: 'AUTH-1' }, 'w1');
    await put(t.ctx, p, { kind: 'SW', title: 'Read prices through the cache', parent: 'AUTH-1' }, 'w2');
    expect(await stateOf(s, 'AUTH-1')).toBe('planned');
    const started = await move(t.ctx, p, 'AUTH-2', { to: 'doing' }, 'm1');
    expect(started.line).toBe('AUTH-2 moved open → doing (start); you hold it while you work it; by its proof, AUTH-1 moved');
    expect(await stateOf(s, 'AUTH-1')).toBe('building');
    for (const [k, i] of [['AUTH-2', 2], ['AUTH-3', 3]] as const) {
      if (k === 'AUTH-3') await move(t.ctx, p, k, { to: 'doing' }, `m${i}a`);
      await hold(t.ctx, p, k, 'me', `h${i}`);
      await move(t.ctx, p, k, { to: 'done' }, `m${i}`);
    }
    expect(await stateOf(s, 'AUTH-1')).toBe('shipped');
    // Reopening a part needs no holder: it is for an author, who takes it (VAN-3136). Proof never moves the roadmap item back (VAN-3130).
    await move(t.ctx, p, 'AUTH-3', { to: 'doing', note: 'the cache misses' }, 'm4');
    expect(await stateOf(s, 'AUTH-1')).toBe('shipped');
    const events = await t.ctx.db.query<{ actor_kind: string; data: { to: string } }>("select e.actor_kind, e.data from item_events e join items i on i.id = e.item_id where i.key = 'AUTH-1' and e.type = 'moved' order by e.position");
    // Between its parts nobody is on it, so it rests, still started, until the next part starts (VAN-3136, VAN-3164).
    expect(events.map((e) => `${e.actor_kind}:${e.data.to}`)).toEqual(['system:building', 'system:resting', 'system:building', 'system:shipped']);
    const [card] = await get(t.ctx, p, ['AUTH-1']);
    if (!card || !('card' in card)) throw new Error('no card');
    expect(card.card.proof).toMatch(/^2 items \(1 done, 1 under way\); newest \d{4}-\d{2}-\d{2}$/);
  });

  test('no person types a roadmap item\'s status; reported done, it is done on their word until proof certifies it (VAN-3079)', async () => {
    const s = await seeded();
    const { t, p } = s;
    await put(t.ctx, p, { kind: 'PLAN', title: 'Nothing tracks this yet' }, 'r1');
    const err = await move(t.ctx, p, 'AUTH-1', { to: 'building' }, 'm1').then(() => undefined, (e: unknown) => e as HttpError);
    expect(err?.message).toContain('is for proof');
    expect(err?.message).toContain('report done → reported (needs note)');
    await move(t.ctx, p, 'AUTH-1', { to: 'reported', note: 'shipped by hand on Friday' }, 'm2');
    expect(await stateOf(s, 'AUTH-1')).toBe('reported');
    const reported = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect([reported.class, reported.grade]).toEqual(['done', 'attested']);
    // Proof that lands later moves it on; proof under way never undoes a person's done.
    await put(t.ctx, p, { kind: 'SW', title: 'The work after all' }, 'w1');
    await link(t.ctx, p, 'AUTH-1', { rel: 'proof', target: 'AUTH-2' }, 'l1');
    await move(t.ctx, p, 'AUTH-2', { to: 'doing' }, 'm3');
    expect(await stateOf(s, 'AUTH-1')).toBe('reported');
    await hold(t.ctx, p, 'AUTH-2', 'me', 'h1');
    await move(t.ctx, p, 'AUTH-2', { to: 'done' }, 'm4');
    expect(await stateOf(s, 'AUTH-1')).toBe('shipped');
    // Its only proof was finished on its holder's word, so the parent is only as sure: attested.
    expect((await findItem(t.ctx, p, 'AUTH-2')).item.grade).toBe('attested');
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.grade).toBe('attested');
  });

  test('3038: report done may carry the day the work was done, never later than today; it reads as attested until proof moves the item', async () => {
    const s = await seeded();
    const { t, p } = s;
    await put(t.ctx, p, { kind: 'PLAN', title: 'Done before the hub' }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Dropped' }, 'r2');
    const refused = (to: string, on: string, key: string, item = 'AUTH-1') => move(t.ctx, p, item, { to, note: 'a note', on }, key).then(() => '', (e: Error) => e.message);
    expect(await refused('reported', '2999-01-01', 'm1')).toContain('is after today');
    expect(await refused('reported', '2026-02-30', 'm2')).toContain('is not a day');
    expect(await refused('dropped', '2026-01-05', 'm3', 'AUTH-2')).toContain('drop takes no day (on)');
    const line = await move(t.ctx, p, 'AUTH-1', { to: 'reported', note: 'shipped in March', on: '2026-03-02' }, 'm4');
    expect(line.line).toContain('done on 2026-03-02, attested');
    const item = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect([item.state, item.class, item.grade, item.attested, item.began]).toEqual(['reported', 'done', 'attested', '2026-03-02', null]);
    const [card] = await get(t.ctx, p, ['AUTH-1']);
    expect(card && 'card' in card ? [card.card.attested, card.card.proof] : []).toEqual(['2026-03-02', expect.stringContaining('; done on 2026-03-02, attested')]);
    expect(await kindOutline(t.ctx, p, 'PLAN', undefined)).toContain('[AUTH-1 (Done before the hub)](http://hub.test/w/author/work/AUTH-1)  reported  owner author@example.com  done on 2026-03-02, attested');
    // Proof that lands moves it on, and the attested day goes with the state it came with.
    await put(t.ctx, p, { kind: 'SW', title: 'The work after all' }, 'w1');
    await link(t.ctx, p, 'AUTH-1', { rel: 'proof', target: 'AUTH-3' }, 'l1');
    await hold(t.ctx, p, 'AUTH-3', 'me', 'h1');
    await move(t.ctx, p, 'AUTH-3', { to: 'doing' }, 'm5');
    await move(t.ctx, p, 'AUTH-3', { to: 'done' }, 'm6');
    const shipped = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect([shipped.state, shipped.attested]).toEqual(['shipped', null]);
  });

  test('a box named as proof ships the item when a connector sees its real thing, and a box bound to nothing is never proof', async () => {
    const s = await seeded();
    const { t, p, ws } = s;
    await put(t.ctx, p, { kind: 'PLAN', title: 'The price cache runs' }, 'r1');
    await link(t.ctx, p, 'AUTH-1', { rel: 'proof', target: `${ws.slug}/shop#cache` }, 'l1');
    const doc = (await t.ctx.db.query<{ id: string; org_id: string }>("select id, org_id from documents where slug = 'shop'"))[0]!;
    const report = async (items: unknown[]) => {
      await t.ctx.db.query("insert into drift_reports (org_id, document_id, version_id, report, counts) select $1, $2, head_version_id, $3, '{}' from documents where id = $2 on conflict (document_id) do update set report = excluded.report, updated_at = now()", [doc.org_id, doc.id, JSON.stringify({ items, counts: {} })]);
      return reworkDocument(t.ctx, doc.org_id, doc.id);
    };
    expect(await report([{ kind: 'declared-not-observed', nodeId: 'cache', bind: 'kubectl:deployment:shop/cache' }])).toEqual([]);
    expect(await stateOf(s, 'AUTH-1')).toBe('planned');
    expect(await report([])).toEqual(['AUTH-1']);
    expect(await stateOf(s, 'AUTH-1')).toBe('shipped');
    await put(t.ctx, p, { kind: 'PLAN', title: 'The API is declared only' }, 'r2');
    await link(t.ctx, p, 'AUTH-2', { rel: 'proof', target: `${ws.slug}/shop#api` }, 'l2');
    await report([]);
    expect(await stateOf(s, 'AUTH-2')).toBe('planned');
    const [card] = await get(t.ctx, p, ['AUTH-2']);
    if (!card || !('card' in card)) throw new Error('no card');
    expect(card.card.proof).toContain('bound to nothing a connector reads');
  });

  test('a Markdown roadmap comes in once, a done row comes in reported, and the Work tab shows it as a roadmap', async () => {
    const s = await seeded();
    const { t, p, ws } = s;
    const md = ['# Platform roadmap', '', '| Outcome | Horizon | Owner | Status |', '|---|---|---|---|', '| Prices answer from a cache | Now | platform | in progress |', '| One sign-in for every tool | Next | identity | |', '| Old reports retired | Later | data | Done |'].join('\n');
    expect((await importRoadmap(t.ctx, p, 'PLAN', md, true))[0]).toBe('would make author/platform-roadmap item: Prices answer from a cache (now)');
    const lines = await importRoadmap(t.ctx, p, 'PLAN', md, false);
    expect(lines[0]).toBe('created AUTH-1: Prices answer from a cache (Planned)');
    expect(lines[2]).toContain('AUTH-3 moved planned → reported (report done)');
    expect((await importRoadmap(t.ctx, p, 'PLAN', md, false)).every((l) => l.startsWith('created') || l.includes('moved'))).toBe(true);
    expect(Number((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from items i join item_kinds k on k.id = i.kind_id where k.id = (select kind_id from key_codes where code = 'PLAN')"))[0]!.n)).toBe(3);
    const bullets = parseRoadmap('## Now\n\n- [x] Ship the cache\n- Read through it\n\n## Later\n\n- Retire the old API');
    expect(bullets.map((r) => `${r.horizon}:${r.done}:${r.title}`)).toEqual(['now:true:Ship the cache', 'now:false:Read through it', 'later:false:Retire the old API']);
    const me = await t.bearer('author');
    const opened = (await workPage(t, `/w/${ws.slug}?tab=work&kind=PLAN`, me.headers)).list;
    // A roadmap kind opens on Focus, its timeline of outcomes a tab away, drawn by the roadmap surface (VAN-3125).
    expect(opened?.display.view).toBe('focus');
    expect(opened?.source.mount?.timeline).toMatchObject({ kind: 'author/platform-roadmap', look: 'timeline' });
    expect(opened?.source.groupings.find((g) => g.id === 'state')?.groups.map((g) => g.id)).toContain('planned');
    const roadmap = await roadmapOf(t.ctx, me.principal, 'PLAN');
    expect(roadmap.items.filter((i) => i.lane === 'now')).toHaveLength(1);
    expect(roadmap.items.map((i) => i.stateText)).toContain('Reported done');
  });

  test('a document\'s plan lists the items a reader may see that add, change, or retire its boxes, and a lifecycle view counts its states', async () => {
    const s = await seeded();
    const { t, p, ws } = s;
    await put(t.ctx, p, { kind: 'PLAN', title: 'Add the cache', owner: 'me', body: SEEN, labels: { horizon: 'next' } }, 'r1');
    await link(t.ctx, p, 'AUTH-1', { rel: 'adds', target: `${ws.slug}/shop#cache` }, 'l1');
    await link(t.ctx, p, 'AUTH-1', { rel: 'changes', target: `${ws.slug}/shop#api` }, 'l2');
    const me = await t.bearer('author');
    const shop = (await t.ctx.db.query<{ id: string }>("select id from documents where slug = 'shop'"))[0]!.id;
    const plan = (await t.json(`/api/v1/documents/${shop}/plan`, { headers: me.headers })).body as { items: { key: string; horizon: string; effects: { rel: string; id: string }[] }[]; lifecycle?: unknown };
    expect(plan.items).toEqual([expect.objectContaining({ key: 'AUTH-1', horizon: 'next', effects: [{ rel: 'adds', id: 'cache' }, { rel: 'changes', id: 'api' }] })]);
    expect(plan.lifecycle).toBeUndefined();
    const stranger = await t.bearer('stranger');
    expect((await t.json(`/api/v1/documents/${shop}/plan`, { headers: stranger.headers })).status).toBe(403);
    const roadmapDoc = (await t.ctx.db.query<{ id: string }>("select document_id as id from item_kinds where id = (select kind_id from key_codes where code = 'PLAN')"))[0]!.id;
    expect(((await t.json(`/api/v1/documents/${roadmapDoc}/plan`, { headers: me.headers })).body as { lifecycle?: unknown }).lifecycle).toBeUndefined();
  });

  test('a ticket an outside tracker holds is proof: under way while the connector reports it, done once a read since the link drops it', async () => {
    const s = await seeded();
    const { t, p, ws } = s;
    const wsId = (await t.ctx.db.query<{ id: string; org_id: string }>('select id, org_id from workspaces where slug = $1', [ws.slug]))[0]!;
    await t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id) values ('src1', $1, 'Jira', 'jira', $2, 'jira', 'jira-client')", [wsId.org_id, wsId.id]);
    await t.ctx.db.query("insert into observed_items (source_id, key, data, observed) values ('src1', 'jira:OPS-12@key:cache', $1, '2026-11-21T10:00:00Z')", [JSON.stringify({ id: 'OPS-12', status: 'In Progress' })]);
    await put(t.ctx, p, { kind: 'PLAN', title: 'Tracked in Jira' }, 'r1');
    expect((await link(t.ctx, p, 'AUTH-1', { rel: 'proof', target: `ticket:${ws.slug}/jira#OPS-12` }, 'l1')).line).toContain('by its proof, AUTH-1 moved');
    expect(await stateOf(s, 'AUTH-1')).toBe('building');
    expect((await link(t.ctx, p, 'AUTH-1', { rel: 'proof', target: `ticket:${ws.slug}/nojira#OPS-99` }, 'l2').catch((e: Error) => e))).toBeInstanceOf(Error);
    await t.ctx.db.query("delete from observed_items where source_id = 'src1'");
    // Gone from what is open, but not read since the link: nothing says it closed yet, and nothing holds it, so it rests, still started (VAN-3136, VAN-3164).
    expect(await reworkSource(t.ctx, wsId.org_id, 'src1')).toEqual(['AUTH-1']);
    expect(await stateOf(s, 'AUTH-1')).toBe('resting');
    await t.ctx.db.query("insert into source_runs (id, org_id, source_id, trigger, status, started_at, finished_at) values ('run1', $1, 'src1', 'push', 'ok', now(), now() + interval '1 second')", [wsId.org_id]);
    expect(await reworkSource(t.ctx, wsId.org_id, 'src1')).toEqual(['AUTH-1']);
    expect(await stateOf(s, 'AUTH-1')).toBe('shipped');
  });
});
