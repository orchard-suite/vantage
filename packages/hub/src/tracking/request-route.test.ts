/** Where a request belongs, read from its own words (VAN-3155 point 6): filed there by every way in, filed nowhere when no space fits, and sent on whole by a team it does not belong to. */
import { describe, expect, test } from 'bun:test';
import { agent, person } from '../mcp/testing.ts';
import { replaceManagers } from '../people/managers.ts';
import { world } from '../testing.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import { stateRead } from './state-read.ts';
import type { Route } from './request-route.ts';

const TREE = `source: hub
scopes:
  - id: acme
    name: Acme
    kind: organization
    steward: ada@example.com
    topics:
      refunds: { owner: payments, applies: When a shopper wants money back for an order. }
      berths: { workspace: harbor, applies: When a boat needs a place at the dock. }
  - { id: payments, name: Payments, kind: team, parent: acme, steward: dee@example.com }
  - { id: counter, name: Counter, kind: team, parent: acme }
  - { id: vault, name: Vault, kind: team, parent: acme, steward: dee@example.com }
workspaces:
  shop: counter
  payments: payments
`;

/** Ada runs it all; Cy works the shop and nothing else; Bob asks. The shop and Payments take requests from everyone, the harbor from nobody but its own. */
const estate = world(async (t) => {
  const [ada, bob, cy] = [await t.bearer('ada', { admin: true }), await t.bearer('bob'), await t.bearer('cy')];
  await t.bearer('dee');
  const send = async (path: string, method: string, body: unknown): Promise<void> => {
    const r = await t.json(path, { method, headers: ada.headers, body: JSON.stringify(body) });
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
  };
  for (const [name, prefix] of [['Shop', 'ASK'], ['Payments', 'PAY'], ['Harbor', 'HAR']] as const) {
    await send('/api/v1/workspaces', 'POST', { name });
    await send(`/api/v1/workspaces/${name.toLowerCase()}/documents`, 'POST', { yaml: `title: ${name} requests\nkind: { prefix: ${prefix}, name: ${name} requests, base: request }\nviews: []\n` });
  }
  await t.ctx.db.query("delete from filers where workspace_id = (select id from workspaces where slug = 'harbor')");
  await send('/api/v1/workspaces/shop/members', 'PUT', { members: [{ who: 'cy@example.com', role: 'author' }] });
  await (await person(t, ada.headers)).call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
  return { ada, bob, cy };
});

type Hub = Awaited<ReturnType<typeof estate>>;
const route = async (t: Hub, who: { headers: Record<string, string> }, body: Record<string, string>): Promise<Route & { places: { slug: string }[] }> => (await t.json('/api/v1/requests/route', { method: 'POST', headers: who.headers, body: JSON.stringify(body) })).body as never;
let nth = 0;
const put = (t: Hub, who: { headers: Record<string, string> }, body: Record<string, string>) => t.json('/api/v1/items', { method: 'PUT', headers: { ...who.headers, 'idempotency-key': `route-${++nth}` }, body: JSON.stringify(body) });
const filed = async (t: Hub): Promise<number> => (await t.ctx.db.query('select 1 from items')).length;

describe('where a request belongs', () => {
  test('is the space of its topic before the team it names, then the team, and never one that is closed to its asker', async () => {
    const t = await estate();
    const { bob } = t.made;
    const topic = await route(t, bob, { title: 'A refund for a broken lamp', body: 'I bought it at the counter.' });
    expect(topic.pick).toMatchObject({ space: 'payments', rule: 'topic', why: 'Payments looks after refunds.' });
    expect(topic.pick?.lane?.name).toBeTruthy();
    expect(topic.places.map((x) => x.slug)).toEqual(['payments', 'shop']);
    expect((await route(t, bob, { title: 'The counter closes too early' })).pick).toMatchObject({ space: 'shop', rule: 'team' });
    // The right team is known and takes nothing from Bob: he hears whom to ask, and it never goes to a team it is not for.
    const shut = await route(t, bob, { title: 'Berths for two boats' });
    expect([shut.pick, shut.ask?.who]).toEqual([undefined, 'ada@example.com']);
    expect(shut.ask?.why).toContain('takes no requests from you');
    // A thing whose own team has no space answers through its steward.
    expect((await route(t, bob, { title: 'Open the vault' })).ask).toMatchObject({ who: 'dee@example.com' });
  });

  test("names a person's own space only to whoever may file there, and a restricted space to nobody outside it", async () => {
    const t = await estate();
    const { bob } = t.made;
    expect((await route(t, bob, { title: 'Ask cy@example.com for a hand' })).pick).toBeUndefined();
    // Once Bob manages Cy it goes to Cy, whom nobody has asked anything yet.
    await replaceManagers(t.ctx.db, bob.principal.orgId, [{ person: ['cy@example.com'], manager: ['bob@example.com'] }]);
    const direct = await route(t, bob, { title: 'Ask cy@example.com for a hand' });
    expect([direct.pick?.rule, direct.pick?.lane?.name, direct.places.map((x) => x.slug)]).toEqual(['person', 'Manager', ['payments', 'shop', direct.pick!.space]]);
    await t.ctx.db.query("update workspaces set level = 'restricted', name = 'Pier nine' where slug = 'harbor'");
    const shut = await route(t, bob, { title: 'Berths for two boats' });
    expect(JSON.stringify(shut)).not.toContain('Pier nine');
    expect([shut.pick, shut.ask?.why]).toEqual([undefined, 'Berths is looked after by a team that takes no requests from you.']);
  });

  test('is where an agent files it when it names no space, and with no space that fits nothing is filed', async () => {
    const t = await estate();
    const b = await agent(t, t.made.bob.headers);
    const words = 'A refund for a broken lamp\n\nIt came in two pieces.';
    const found = await b.call('vantage_find', { in: 'request', query: words });
    expect(found).toContain('It belongs in Payments (request/payments): Payments looks after refunds.');
    const before = await filed(t);
    const lost = await b.attempt('vantage_write', { writes: [{ address: 'request', text: '---\ntitle: A louder doorbell\n---\n' }] });
    expect(lost.text).toContain('nothing was filed');
    expect(lost.text).toContain('Ask ada@example.com');
    expect(await b.call('vantage_find', { in: 'request', query: 'A louder doorbell' })).toContain('No space fits');
    expect(await filed(t)).toBe(before);
    const landed = await b.call('vantage_write', { writes: [{ address: 'request', text: '---\ntitle: A refund for a broken lamp\n---\n\nIt came in two pieces.\n' }] });
    expect(landed).toContain('PAY-1');
    expect(landed).toContain('it went to Payments: Payments looks after refunds.');
  });

  test('is asked on a page that names no space, with every space the reader may pick', async () => {
    const t = await estate();
    const page = (await (await t.app.request('/request', { headers: { ...t.made.bob.headers, [PAGE_HEADER]: '1' } })).json()) as { view: { places: { slug: string }[] } };
    expect(page.view.places.map((x) => x.slug)).toEqual(['payments', 'shop']);
    const form = await t.json('/api/v1/requests/payments', { headers: t.made.bob.headers });
    expect(form.body['asks']).toMatchObject({ name: 'Payments requests' });
    expect((await t.json('/api/v1/requests/harbor', { headers: t.made.bob.headers })).status).toBe(403);
    // A live copy of a tracker takes no writes, so it is no place to ask.
    await t.ctx.db.query("insert into workspace_mirrors (workspace_id, org_id, tracker, site, project, kind_id, mapping, live) select w.id, w.org_id, 'youtrack', 'https://tracker.example.com', 'ASK', k.id, '', true from workspaces w join item_kinds k on k.workspace_id = w.id where w.slug = 'shop'");
    expect((await route(t, t.made.bob, { title: 'A refund for a broken lamp' })).places.map((x) => x.slug)).toEqual(['payments']);
  });
});

describe('a request that is not its team\'s', () => {
  test('goes on to the space it belongs in as a new one there, with a line its asker reads, and its askers still on it', async () => {
    const t = await estate();
    const { ada, bob, cy } = t.made;
    const made = await put(t, bob, { kind: 'ASK', title: 'A refund for a broken lamp', body: 'It came in two pieces.' });
    const key = made.body['key'] as string;
    expect(key, JSON.stringify(made.body)).toBe('ASK-1');
    await t.json(`/api/v1/items/${key}/hold`, { method: 'POST', headers: { ...cy.headers, 'idempotency-key': 'hold' }, body: JSON.stringify({ person: 'me' }) });
    // The shop's own team has no part in Payments, and the hub still says where it goes.
    expect((await route(t, cy, { item: key })).pick).toMatchObject({ space: 'payments' });
    // Only its team sends it on, and only to a space someone who holds it may file in.
    expect((await put(t, bob, { item: key, kind: 'payments' })).status).toBe(403);
    expect((await put(t, cy, { item: key, kind: 'harbor' })).status).toBe(403);
    const on = await put(t, cy, { item: key, kind: 'payments', why: 'They hold the ledger' });
    expect(on.body['key'], JSON.stringify(on.body)).toBe('PAY-1');
    const a = await agent(t, ada.headers);
    const there = await a.call('vantage_read', { address: 'PAY-1' });
    expect(there).toContain('It came in two pieces.');
    const s = (await stateRead(t.ctx.db, (await t.ctx.db.query<{ id: string }>("select id from items where key = 'PAY-1'"))[0]!.id))!;
    expect([s.state, s.askerId, s.holders]).toEqual(['new', bob.principal.userId, []]);
    // Bob follows it by the key he knows, and reads where it went and why.
    const b = await agent(t, bob.headers);
    expect(await b.call('vantage_read', { address: 'ASK-1#notes' })).toContain('Shop sent this on to Payments, where it is PAY-1. They hold the ledger.');
  });

  test("goes on into a person's own space only when their manager asked it, whoever sends it", async () => {
    const t = await estate();
    const { ada, bob, cy } = t.made;
    await replaceManagers(t.ctx.db, bob.principal.orgId, [{ person: ['cy@example.com'], manager: ['bob@example.com'] }]);
    const own = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [cy.principal.userId]))[0]!.slug;
    const title = 'A hand from cy@example.com with the till';
    const [bobs, cys] = [(await put(t, bob, { kind: 'ASK', title })).body['key'] as string, (await put(t, cy, { kind: 'ASK', title: 'A new till for cy@example.com' })).body['key'] as string];
    expect((await route(t, cy, { item: bobs })).pick?.space).toBe(own);
    expect((await route(t, ada, { item: cys })).places.map((x) => x.slug)).not.toContain(own);
    expect((await put(t, ada, { item: cys, kind: own })).status).toBe(403);
    const on = await put(t, cy, { item: bobs, kind: own });
    expect([on.status, on.body['line'] ?? JSON.stringify(on.body)]).toEqual([201, expect.stringContaining('was sent on to')]);
  });
});
