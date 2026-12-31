/** A space's lanes (VAN-3155): each asker is in one, its gate holds their change and the work it becomes, and a product reads the same answer the gate does. */
import { describe, expect, test } from 'bun:test';
import { itemPage, spaceSettings, TEST_MODULE_ROLE, world } from '../testing.ts';
import { itemOutline } from '../text/items.ts';
import { askedCounts } from './asker-read.ts';
import { runQuery } from './query-read.ts';
import { askedOutside } from './align-read.ts';
import { findItem } from './access.ts';
import { cardOf } from './read.ts';
import { factsPass, readinessOf } from './item-facts.ts';
import { replaceManagers } from '../people/managers.ts';

const ASKS = 'title: Shop requests\nkind: { prefix: ASK, name: Shop requests, base: request }\nviews: []\n';
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: agentic-work }\nviews: []\n';

const shop = world(async (t) => {
  // Ada owns the shop, bob writes it, cy reads it as everyone in the organization does, dan manages ada, and eve manages dan.
  const [ada, bob, cy, dan, eve] = [await t.bearer('ada'), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('dan'), await t.bearer('eve')];
  const org = ada.principal.orgId;
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop', slug: 'shop' }) })).body as { id: string };
  for (const yaml of [ASKS, WORK]) expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  for (const g of [{ role: 'author', subjectKind: 'user', subjectId: bob.principal.userId }, { role: 'viewer', subjectKind: 'org', subjectId: org }]) expect((await t.json('/api/v1/workspaces/shop/grants', { method: 'POST', headers: ada.headers, body: JSON.stringify(g) })).status).toBe(201);
  await replaceManagers(t.ctx.db, org, [{ person: ['ada@example.com'], manager: ['dan@example.com'] }, { person: ['dan@example.com'], manager: ['eve@example.com'] }]);
  return { ada, bob, cy, dan, eve, org, wsId: ws.id };
});

async function seeded() {
  const t = await shop();
  type Who = 'ada' | 'bob' | 'cy' | 'dan' | 'eve';
  const as = (who: Who) => (method: string, path: string, body?: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...t.made[who].headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const file = async (who: Who, title: string, kind = 'ASK', labels?: Record<string, string>): Promise<string> => (await as(who)('PUT', '/items', { kind, title, ...(labels ? { labels } : {}) })).body['key'] as string;
  const card = async (key: string) => cardOf(t.ctx, t.made.ada.principal, await findItem(t.ctx, t.made.ada.principal, key));
  const lane = async (key: string) => (await card(key)).lane;
  /** Work bob files from a request, and the answer an accept of that request gets. */
  const work = async (from: string): Promise<string> => {
    const key = await file('bob', `The work for ${from}`, 'SW');
    expect((await as('bob')('POST', `/items/${key}/links`, { rel: 'came-from', target: from })).status).toBe(200);
    return key;
  };
  const accept = (key: string) => as('bob')('POST', `/items/${key}/move`, { to: 'accepted', note: 'Yes.' });
  const set = (who: Who, lanes: unknown) => as(who)('PATCH', '/workspaces/shop', { settings: { lanes } });
  const stands = async (key: string) => {
    await factsPass(t.ctx.db);
    return readinessOf(t.ctx.db, (await findItem(t.ctx, t.made.ada.principal, key)).item.id);
  };
  return { ...t, as, file, card, lane, work, accept, set, stands };
}

const LANES = [
  { name: 'Platform', holders: ['bob@example.com'], gate: { weigh: false } },
  { name: 'Managers', holders: ['managers'], gate: { weigh: false, plan: 'person', check: 'person' } },
  { name: 'Everyone', holders: [], gate: { weigh: true, check: 'agent' } },
];

describe("a space's lanes", () => {
  test('a space that names none holds a change from anyone but its team and its managers, and a person who only reads it is outside', async () => {
    const s = await seeded();
    const [mine, reads, boss, above] = [await s.file('bob', 'A price feed'), await s.file('cy', 'Faster search'), await s.file('dan', 'A sales page'), await s.file('eve', 'A gift page')];
    expect([await s.lane(mine), await s.lane(reads), await s.lane(boss), await s.lane(above)]).toEqual(['Team', 'Outside', 'Managers', 'Managers']);
    for (const key of [reads, boss]) await s.work(key);
    // Reading the space, as a grant to the whole organization gives, is no way past the check.
    const refused = await s.accept(reads);
    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.body)).toContain('Align it first');
    // A manager's request is answered like any other: it waits on a yes or a no, and is not held.
    expect([await s.stands(reads), await s.stands(boss)]).toEqual(['incoming', 'incoming']);
    expect((await s.accept(boss)).status).toBe(200);
    expect((await s.as('bob')('POST', `/items/${above}/move`, { to: 'declined', note: 'The shop sells no gifts.' })).status).toBe(200);
    // The page and the text say the lane, worked out now.
    expect(await itemOutline(s.ctx, s.made.ada.principal, reads)).toContain('lane: Outside');
    const page = await itemPage(s, `/w/shop/work/${reads}`, s.made.bob.headers);
    expect(page.side.who.find((r) => r.label === 'Asker group')?.value).toEqual({ kind: 'text', text: 'Outside' });
    expect(JSON.stringify(page.card)).toContain('from the Outside group');
    // The org tree moves, and so does the lane, with the facts a list reads.
    await replaceManagers(s.ctx.db, s.made.org, [{ person: ['ada@example.com'], manager: ['cy@example.com'] }]);
    expect([await s.lane(reads), await s.lane(above)]).toEqual(['Managers', 'Outside']);
    expect(await askedOutside(s.ctx.db, (await findItem(s.ctx, s.made.ada.principal, reads)).item.id)).toBe(false);
  });

  test("a lane's gate holds the work a request became, the stricter of it, the space's, and the kind's", async () => {
    const s = await seeded();
    expect((await s.set('ada', LANES)).status).toBe(200);
    const boss = await s.file('dan', 'A sales page');
    const from = await s.work(boss);
    const own = await s.file('bob', 'Cache the prices', 'SW');
    expect(await s.lane(from)).toBe('Managers');
    const levels = async (key: string) => (await findItem(s.ctx, s.made.bob.principal, key)).caller.steps;
    expect(await levels(from)).toEqual({ plan: 'person', check: 'person' });
    expect(await levels(own)).toBeUndefined();
    // The space asks for more than a lane does, and the lane never lowers it.
    expect((await s.as('ada')('PATCH', '/workspaces/shop', { settings: { steps: { check: 'person' } } })).status).toBe(200);
    const other = await s.work(await s.file('cy', 'Faster search'));
    expect(await levels(other)).toEqual({ check: 'person' });
    expect(await levels(own)).toEqual({ check: 'person' });
  });

  test('work hides how many asked for it and in which lane, counts one person twice, or a list of it does not sort by them', async () => {
    const s = await seeded();
    expect((await s.set('ada', LANES)).status).toBe(200);
    const [cash, card, gifts] = [await s.file('cy', 'Pay in cash', 'ASK', { type: 'change' }), await s.file('dan', 'Pay by card', 'ASK', { type: 'change' }), await s.file('cy', 'Gift cards', 'ASK', { type: 'change' })];
    for (const who of ['dan', 'eve'] as const) expect((await s.as(who)('POST', `/items/${cash}/askers`, {})).status).toBe(200);
    // The request stays in its first asker's lane, whoever joins it.
    expect(await s.lane(cash)).toBe('Everyone');
    const small = await s.work(gifts);
    const big = await s.work(cash);
    expect((await s.as('bob')('POST', `/items/${big}/links`, { rel: 'came-from', target: card })).status).toBe(200);
    expect((await s.card(big)).askedBy).toEqual({ who: ['cy@example.com', 'dan@example.com', 'eve@example.com'], lanes: [{ name: 'Managers', count: 2 }, { name: 'Everyone', count: 1 }], more: 0 });
    const alone = await s.file('bob', 'Tidy the till', 'SW');
    const asked = await runQuery(s.ctx, s.made.ada.principal, 'kind: SW sort: asked columns: asked');
    expect(asked.rows.map((r) => [r.key, r.columns?.['asked']])).toEqual([[big, '3'], [small, '1'], [alone, 'none']]);
    expect((await runQuery(s.ctx, s.made.ada.principal, 'kind: SW sort: -asked')).rows.map((r) => r.key))).toEqual([alone, small, big]);
    const counts = await askedCounts(s.ctx.db, s.made.org, [s.made.wsId]);
    expect((await findItem(s.ctx, s.made.ada.principal, big)).item.id).toSatisfy((id) => counts.get(id) === 3);
  });

  test('an asker enters the highest lane that names them, and only the owner or a Platform admin sets the list', async () => {
    const s = await seeded();
    const team = await s.file('bob', 'A price feed');
    expect((await s.set('bob', LANES)).status).toBe(403);
    expect((await s.set('ada', LANES)).status).toBe(200);
    expect(await s.lane(team)).toBe('Platform');
    // The owner is in no lane this list names but the last, so their own asks are weighed as the list says.
    expect(await s.lane(await s.file('ada', 'A stock page'))).toBe('Everyone');
    // Dan is named twice: the first lane holds him.
    expect((await s.set('ada', [{ name: 'Leads', holders: ['dan@example.com'], gate: { weigh: true } }, ...LANES])).status).toBe(200);
    expect(await s.lane(await s.file('dan', 'A sales page'))).toBe('Leads');
    for (const [lanes, why] of [
      [[{ name: 'Nobody', holders: [], gate: { weigh: true } }, ...LANES], 'only the last lane may'],
      [[LANES[0], { ...LANES[1], name: 'platform' }, LANES[2]], 'two lanes are named'],
      [[{ name: 'Guests', holders: ['guests'], gate: { weigh: true } }], 'is not someone a group of askers may name'],
    ] as const) {
      const r = await s.set('ada', lanes);
      expect(r.status).toBe(400);
      expect(JSON.stringify(r.body)).toContain(why);
    }
    const outline = JSON.stringify((await s.as('cy')('GET', '/workspaces/shop/lanes')).body);
    expect(outline).toContain('bob@example.com');
    const admin = await s.bearer('root', { admin: true });
    expect((await s.json('/api/v1/workspaces/shop', { method: 'PATCH', headers: admin.headers, body: JSON.stringify({ settings: { lanes: null } }) })).status).toBe(200);
    expect(await s.lane(team)).toBe('Team');
    const m = await spaceSettings(s, 'shop', s.made.ada.headers);
    expect([m.lanes?.owner, m.lanes?.own, m.lanes?.list.map((l) => l.name)]).toEqual([true, false, ['Team', 'Managers', 'Outside']]);
  });

  test("a product's app learns the lane a person enters where its kinds live, and nowhere else", async () => {
    const s = await seeded();
    const admin = await s.bearer('root', { admin: true });
    expect((await s.json('/api/v1/workspaces', { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Back office', slug: 'office' }) })).status).toBe(201);
    expect((await s.json('/api/v1/apps', { method: 'POST', headers: admin.headers, body: JSON.stringify({ clientId: 'forms-client', name: 'Forms', workspace: 'shop', kinds: ['ASK'] }) })).status).toBe(200);
    const forms = await s.connector('forms-client', { roles: [TEST_MODULE_ROLE] });
    const ask = (at: string, who: string) => s.json(`/api/v1/workspaces/${at}/lanes?person=${who}@example.com`, { headers: forms });
    expect((await ask('shop', 'cy')).body).toMatchObject({ person: 'cy@example.com', lane: 'Outside', gate: { weigh: true } });
    expect((await ask('shop', 'eve')).body).toMatchObject({ lane: 'Managers', gate: { weigh: false } });
    expect((await ask('office', 'cy')).status).toBe(404);
    // Someone who may only ask learns their own lane, and no one else's.
    expect((await s.as('ada')('POST', '/workspaces/shop/grants', { role: 'filer', subjectKind: 'org', subjectId: s.made.org })).status).toBe(201);
    expect((await s.as('cy')('GET', '/workspaces/shop/lanes?person=cy@example.com')).body).toMatchObject({ lane: 'Outside' });
    expect((await s.as('cy')('GET', '/workspaces/shop/lanes?person=bob@example.com')).status).toBe(403);
  });
});
