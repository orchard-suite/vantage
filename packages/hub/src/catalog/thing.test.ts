/** One thing of the catalog and everything asked about it (VAN-3222): who sees the page, what it lists, and that the hub keeps nothing of the thing. */
import { describe, expect, test } from 'bun:test';
import { pageModel, personCheck, world, type TestOptions } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { agent } from '../mcp/testing.ts';
import { HttpError } from '../http.ts';
import { move, put } from '../tracking/write.ts';
import { find } from '../tracking/read.ts';
import { findItem } from '../tracking/access.ts';
import { cardOf } from '../tracking/read.ts';
import { askedAt } from '../sprout/thing-chat.ts';
import { THING_ITEMS } from './thing-items.ts';

/** A fact only the catalog holds: no row of the hub may ever say it. */
const FACT = 'zebra-serial-7';
const NAME = 'The till at the front';
const KEY = 'fleet/till 7';
const HREF = '/catalog/shop_till/fleet/till%207';
const ABOUT = `catalog:shop_till:${KEY}`;

/** The catalog, which shows the till to everyone but dan, and is down when told to be. */
function catalog(state: { down?: boolean } = {}): { opts: TestOptions; asked: URL[] } {
  const asked: URL[] = [];
  const fetch = Object.assign(
    async (input: string | URL | Request) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      asked.push(url);
      if (state.down) return Response.json({ error: 'starting' }, { status: 503 });
      const hidden = url.searchParams.get('for') !== 'ada@example.com' && url.searchParams.get('for') !== 'bob@example.com';
      if (hidden) return Response.json({ error: 'not found' }, { status: 404 });
      if (url.pathname === '/v1/blueprints/shop_till') return Response.json({ id: 'shop_till', title: 'Till', fields: { serial: { type: 'string', title: 'Serial number' }, spec: { type: 'object', title: 'Spec' }, care_tier: { type: 'string' }, seen: { type: 'datetime', title: 'Last seen' } } });
      if (decodeURIComponent(url.pathname) === `/v1/entities/shop_till/${KEY}`)
        return Response.json({ blueprint: 'shop_till', key: KEY, title: NAME, fields: { serial: FACT, spec: { a: 1 }, care_tier: 'gold', seen: '2026-12-01T15:00:00Z' }, status: { level: 'red', reasons: ['It is offline'] }, outgoing: [{ relation: 'store', title: 'Store', target: { blueprint: 'store', key: 's1' }, targetTitle: 'Main street' }], changes: ['03', '02', '01'].map((d) => ({ at: `2026-12-${d}T15:00:00Z`, kind: 'entity.updated', source: 'fleet', detail: { fields: ['serial'] } })) });
      if (url.pathname === '/v1/action-runs/r1') return Response.json({ id: 'r1', action: 'clean_drawer', actionTitle: 'Clean the drawer', entityTitle: NAME });
      if (url.pathname === '/v1/find') return Response.json({ named: [{ entity: { blueprint: 'shop_till', key: KEY, title: NAME } }, { entity: { blueprint: 'vantage_item', key: 'x', title: 'The hub\'s own' } }] });
      return Response.json({ error: 'not found' }, { status: 404 });
    },
    { preconnect: () => undefined },
  );
  return { opts: { env: { CATALOG_ASK: JSON.stringify({ url: 'https://catalog.example.com', token: 'catalog-ask', web: 'https://orrery.example.com' }) }, fetch }, asked };
}

const shop = world(async (t) => {
  const [ada, bob, dan] = [await t.bearer('ada'), await t.bearer('bob'), await t.bearer('dan')];
  const make = async (name: string, yaml: readonly string[]) => {
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name }) })).body as { slug: string };
    for (const y of yaml) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: y }) })).status).toBe(201);
    return ws.slug;
  };
  const slug = await make('Shop', ['title: Shop requests\nkind: { prefix: ASK, name: Shop requests, base: request }\nviews: []\n', 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n']);
  const vault = await make('Vault', ['title: Vault work\nkind: { prefix: VLT, name: Vault work, base: work-item }\nviews: []\n']);
  await t.ctx.db.query("update workspaces set level = 'restricted' where slug = $1", [vault]);
  await personCheck(t.ctx.db, slug);
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
  return { ada, bob, dan, slug };
});

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

describe('one thing of the catalog', () => {
  test('its page shows its facts and history as the reader, lists what they may read with open ones first, and is no page at all for one the catalog hides it from', async () => {
    const c = catalog();
    const t = await shop(c.opts);
    const { ada, bob, dan } = t.made;
    // An item of any space names a thing, with no connector of the space's own.
    for (const [kind, title] of [['SW', 'Replace its drawer'], ['SW', 'Clean its screen'], ['VLT', 'Audit its key']] as const) await put(t.ctx, ada.principal, { kind, title, about: [ABOUT] }, title);
    await put(t.ctx, bob.principal, { kind: 'ASK', title: 'It prints twice', about: [ABOUT] }, 'a1');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Nothing to do with it' }, 'n1');
    await move(t.ctx, ada.principal, 'ASK-2', { to: 'dropped', note: 'It is clean.' }, 'm1');

    const { view } = await pageModel(t, HREF, ada.headers, 'catalog-thing');
    expect(view.thing).toMatchObject({ title: NAME, kindTitle: 'Till', page: 'https://orrery.example.com/entities/shop_till/fleet%2Ftill%207', health: { level: 'red', reasons: ['It is offline'] }, drawnThere: 1, ties: [{ label: 'Store', things: [{ title: 'Main street', href: '/catalog/store/s1' }] }] });
    expect(view.thing.facts.map((f) => [f.label, f.text])).toEqual([['Serial number', FACT], ['Care tier', 'gold'], ['Last seen', '2026-12-01T15:00:00Z']]);
    // The same change made again and again is one entry.
    expect(view.thing.history).toEqual([{ at: '2026-12-03T15:00:00Z', what: 'Changed Serial number', by: 'fleet', since: '2026-12-01T15:00:00Z', times: 3 }]);
    expect([view.items.open, view.items.closed, view.items.rows.map((r) => r.key)]).toEqual([3, 1, ['ASK-3', 'VLT-1', 'ASK-1', 'ASK-2']]);
    // Bob files in the shop and works nowhere: he sees his own request, and no word of the team's work.
    const his = (await pageModel(t, HREF, bob.headers, 'catalog-thing')).view;
    expect([his.items.open, his.items.closed, his.items.rows.map((r) => r.key)]).toEqual([1, 0, ['ASK-3']]);
    // Every read of the catalog was made as the person who asked.
    expect(new Set(c.asked.map((u) => u.searchParams.get('for')))).toEqual(new Set(['ada@example.com', 'bob@example.com']));

    // Dan is shown nothing there, so nothing here says there is such a thing.
    for (const path of [HREF, '/api/v1/catalog/things/shop_till/fleet/till%207']) {
      const r = await t.app.request(path, { headers: dan.headers });
      expect([path, r.status]).toEqual([path, 404]);
      expect(await r.text()).not.toContain(NAME);
    }
    expect((await refusal(put(t.ctx, dan.principal, { kind: 'ASK', title: 'Mine', about: [ABOUT] }, 'd1'))).status).toBe(400);
    expect((await (await agent(t, dan.headers)).attempt('vantage_read', { addresses: ['catalog/shop_till/fleet/till 7'] })).text).not.toContain(NAME);
  });

  test('Sprout and an agent read the same page as text, and a long list goes on at its next part', async () => {
    const t = await shop(catalog().opts);
    const { ada, bob } = t.made;
    for (let i = 0; i <= THING_ITEMS; i++) await put(t.ctx, ada.principal, { kind: 'SW', title: `Job ${i}`, about: [ABOUT] }, `j${i}`);
    const hub = await agent(t, ada.headers);
    const text = await hub.call('vantage_read', { addresses: [HREF.slice(1)] });
    for (const said of [NAME, FACT, 'Changed Serial number', `Job ${THING_ITEMS}`, `${THING_ITEMS + 1} open and 0 closed`, '#items:2']) expect(text).toContain(said);
    expect(text).not.toContain('Job 0');
    expect(await hub.call('vantage_read', { addresses: [`${HREF.slice(1)}#items:2`] })).toContain('Job 0');
    expect(await (await agent(t, bob.headers)).call('vantage_read', { addresses: [HREF.slice(1)] })).toContain('0 open and 0 closed');
    expect((await find(t.ctx, ada.principal, { about: { thing: `shop_till:${KEY}` } })).total).toBe(THING_ITEMS + 1);
  });

  test('a request and a draft filed from its page are about it, and the hub keeps the link and no fact of the thing', async () => {
    const state: { down?: boolean } = {};
    const t = await shop(catalog(state).opts);
    const { ada, bob, slug } = t.made;
    const { view } = await pageModel(t, HREF, bob.headers, 'catalog-thing');
    expect(view.ask).toBe(`/request/${slug}?about=${encodeURIComponent(ABOUT)}`);
    expect((await pageModel(t, view.ask!, bob.headers, 'request')).view.about).toEqual([{ target: ABOUT, title: NAME, href: HREF }]);
    const headers = { ...bob.headers, 'content-type': 'application/json' };
    const words = { kind: 'ASK', title: 'It prints twice', about: [ABOUT] };
    expect((await t.json('/api/v1/items', { method: 'PUT', headers: { ...headers, 'idempotency-key': 'p1' }, body: JSON.stringify(words) })).body).toMatchObject({ key: 'ASK-1' });
    const at = '/api/v1/me/request-drafts/draft-0001';
    await t.json(at, { method: 'PUT', headers, body: JSON.stringify({ ...words, title: 'It is slow' }) });
    expect((await pageModel(t, `/request/${slug}?draft=draft-0001`, bob.headers, 'request')).view.about).toEqual([{ target: ABOUT, title: NAME, href: HREF }]);
    expect((await t.json(`${at}/send`, { method: 'POST', headers: { ...headers, 'idempotency-key': 'p2' }, body: '{}' })).body).toMatchObject({ key: 'ASK-2' });
    expect((await pageModel(t, HREF, bob.headers, 'catalog-thing')).view.items.rows.map((r) => r.key)).toEqual(['ASK-2', 'ASK-1']);
    // An item's own page names the thing by its key; its name is asked for as the reader.
    const card = await cardOf(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, 'ASK-1'));
    expect(card.related.links).toContainEqual({ label: 'About', targets: [{ text: `shop_till/${KEY}`, url: `${t.ctx.config.PUBLIC_URL}${HREF}` }] });
    expect((await t.json('/api/v1/catalog/things?q=till', { headers: bob.headers })).body).toEqual({ things: [{ kind: 'shop_till', key: KEY, title: NAME, kindTitle: 'Till', href: HREF, about: ABOUT }] });

    const tables = await t.ctx.db.query<{ name: string }>("select quote_ident(table_name) as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'");
    expect(tables.length).toBeGreaterThan(50);
    const holds = (await Promise.all(tables.map(async ({ name }) => ({ name, n: Number((await t.ctx.db.query<{ n: string }>(`select count(*) as n from ${name} x where x::text like $1 or x::text like $2`, [`%${FACT}%`, `%${NAME}%`]))[0]!.n) })))).filter((x) => x.n);
    expect(holds).toEqual([]);

    // A catalog that is down is said as that, never as a thing that is not there and never with facts from before.
    state.down = true;
    const down = await t.app.request(HREF, { headers: bob.headers });
    expect(down.status).toBe(502);
    expect(await down.text()).not.toContain(FACT);
  });
});

test('Ask Sprout on a thing or a run of the catalog opens the one chat its reader has on it, and none for a reader the catalog hides it from', async () => {
  const c = catalog();
  const t = await shop({ ...c.opts, env: { ...c.opts.env, AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
  const { ada, dan } = t.made;
  const asked = async (who: typeof ada, address: string) => askedAt(t.ctx, who.principal, address);
  expect(await asked(ada, `catalog/shop_till/${KEY.split('/').map(encodeURIComponent).join('/')}`)).toMatchObject({ key: `thing:shop_till:${KEY}`, title: NAME });
  const run = 'https://orrery.example.com/actions/runs/r1';
  expect(await asked(ada, run)).toEqual({ key: 'catalog-run:r1', title: `Clean the drawer: ${NAME}`, href: run, address: run });
  for (const address of ['catalog/shop_till/fleet/till%207', run]) expect(await asked(dan, address)).toBeUndefined();
  // Another site's address that looks the same is no run of this catalog.
  expect(await asked(ada, 'https://elsewhere.example.com/actions/runs/r1')).toBeUndefined();
});
