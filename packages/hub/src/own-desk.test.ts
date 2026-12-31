/** A person's own space as a desk of one (VAN-3155 point 19): their manager files a request there and reads its public view on every way out, nobody else files, and the person answers it. */
import { describe, expect, test } from 'bun:test';
import { frameOf, pageModel, spaceSettings, world } from './testing.ts';
import { readDesk } from './desk/read.ts';
import { agent } from './mcp/testing.ts';
import { paletteSearch } from './palette/search.ts';
import { replaceManagers } from './people/managers.ts';
import { askedBy } from './tracking/asked.ts';
import { listsFor } from './tracking/projects.ts';
import { attach, note, put } from './tracking/write.ts';
import { PAGE_HEADER } from './web/app-paths.ts';

/** In every word the person keeps to themselves. */
const OWN = 'zebra';

const desk = world(async (t) => {
  // bob manages ada, cy manages bob, dan works beside ada, and eve administers the hub.
  const eve = await t.bearer('eve', { admin: true });
  const [ada, bob, cy, dan] = [await t.bearer('ada'), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('dan')];
  const orgId = ada.principal.orgId;
  await replaceManagers(t.ctx.db, orgId, [{ person: ['ada@example.com'], manager: ['bob@example.com'] }, { person: ['bob@example.com'], manager: ['cy@example.com'] }]);
  const at = async (id: string) => (await t.ctx.db.query<{ id: string; slug: string }>("select id, slug from workspaces where kind = 'personal' and owner_user_id = $1", [id]))[0]!;
  const own = await at(ada.principal.userId);
  await listsFor(t.ctx, own.id);
  return { ada, bob, cy, dan, eve, orgId, wsId: own.id, slug: own.slug, bobs: (await at(bob.principal.userId)).slug };
});

type Who = 'ada' | 'bob' | 'cy' | 'dan' | 'eve';

async function seeded() {
  const t = await desk();
  const { slug, wsId } = t.made;
  const as = (who: Who) => async (method: string, path: string, body?: unknown) => {
    const r = await t.app.request(path, { method, headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID(), ...t.made[who].headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await r.text();
    return { status: r.status, text, body: (text.startsWith('{') ? JSON.parse(text) : {}) as Record<string, unknown> };
  };
  const file = (who: Who, title: string, more: object = {}, kind = `${slug}/requests`) => as(who)('PUT', '/api/v1/items', { kind, title, ...more });
  const filed = async (who: Who, title: string, more: object = {}): Promise<string> => {
    const r = await file(who, title, more);
    expect([who, r.status, r.text]).toEqual([who, 201, expect.stringContaining('created')]);
    return r.body['key'] as string;
  };
  const move = (who: Who, key: string, body: object) => as(who)('POST', `/api/v1/items/${key}/move`, body);
  const lists = async () => (await t.ctx.db.query<{ name: string }>("select name from item_kinds where workspace_id = $1 and root = 'request'", [wsId])).length;
  return { t, slug, wsId, as, file, filed, move, lists };
}

describe("a person's own space", () => {
  test('takes a request from their manager and a Platform admin alone, by the form, the verb, and a draft, and is offered to nobody else', async () => {
    const { t, slug, as, file, filed, lists } = await seeded();
    // The person's list is made with the first request, and a look at the form makes none.
    expect((await pageModel(t, `/request/${slug}`, t.made.bob.headers, 'request')).view).toMatchObject({ form: { workspace: slug, person: expect.any(String), asks: { address: `${slug}/requests` } } });
    for (const who of ['ada', 'cy', 'dan'] as const) {
      expect([who, (await as(who)('GET', `/request/${slug}`)).status]).toEqual([who, 403]);
      const r = await file(who, 'A price list');
      expect([who, r.status]).toEqual([who, 403]);
      expect(r.text).toContain(who === 'ada' ? 'takes requests from your manager alone' : 'only their manager and a Platform admin file there');
    }
    expect(await lists()).toBe(0);
    // Whom the person lets in reads the space, and still files nothing; a role that files is refused, and so is a list of lanes.
    expect((await as('ada')('PUT', `/api/v1/workspaces/${slug}/members`, { members: [{ who: 'dan@example.com', role: 'author' }] })).status).toBe(200);
    expect((await file('dan', 'A price list')).status).toBe(403);
    for (const role of ['filer', 'stakeholder']) expect([role, (await as('ada')('PUT', `/api/v1/workspaces/${slug}/members`, { members: [{ who: 'cy@example.com', role }] })).status]).toEqual([role, 400]);
    expect((await as('ada')('PATCH', `/api/v1/workspaces/${slug}`, { settings: { lanes: [{ name: 'All', holders: [], gate: { weigh: false } }] } })).status).toBe(400);
    // Help pages open to whoever may file, so a person's space names none.
    expect((await as('ada')('PATCH', `/api/v1/workspaces/${slug}`, { settings: { help: `${slug}/plan` } })).status).toBe(400);
    expect(await lists()).toBe(0);

    const draft = crypto.randomUUID();
    expect((await as('bob')('PUT', `/api/v1/me/request-drafts/${draft}`, { kind: `${slug}/requests`, title: 'Later' })).status).toBe(200);
    expect((await as('bob')('POST', `/api/v1/me/request-drafts/${draft}/send`, {})).status).toBe(200);
    const key = await filed('bob', 'A price list', { labels: { type: 'change' } });
    await filed('eve', 'Old accounts');
    expect(await lists()).toBe(1);
    // It is theirs, read by them and their manager alone, and nobody opens it.
    const item = (await as('ada')('GET', `/api/v1/items/${key}`)).text;
    expect(item).toContain('"lane":"Manager"');
    expect(item).toContain('"private":true');
    expect((await as('bob')('PUT', '/api/v1/items', { item: key, private: false })).status).toBe(400);
    expect((await as('cy')('GET', `/api/v1/items/${key}`)).status).toBe(404);
    // The person's own work there is in nobody's group, and is taken on as they file it.
    const mine = (await as('ada')('PUT', '/api/v1/items', { kind: `${slug}/tasks`, title: 'Call the bank' })).body['key'] as string;
    expect((await as('ada')('GET', `/api/v1/items/${mine}`)).text).not.toContain('"lane"');

    const places = async (who: Who) => (await askedBy(t.ctx, t.made[who].principal)).places.map((p) => p.href);
    expect([await places('bob'), await places('cy'), await places('ada'), await places('dan')]).toEqual([[`/request/${slug}`], [`/request/${t.made.bobs}`], [], []]);
  });

  test('lets the manager read the public view of their request on every way out, and nothing else of the space', async () => {
    const { t, slug, wsId, as, filed } = await seeded();
    const { ada, bob } = t.made;
    const key = await filed('bob', 'A price list', { body: 'Shoppers ask for one.' });
    const other = await filed('eve', `A ${OWN} account`);
    const k = () => crypto.randomUUID();
    const task = (await put(t.ctx, ada.principal, { kind: `${slug}/tasks`, title: `Buy a ${OWN}`, body: `The ${OWN} shop.` }, k())).key;
    const work = (await put(t.ctx, ada.principal, { kind: `${slug}/work`, title: `Print the ${OWN} list` }, k())).key;
    expect((await as('ada')('POST', `/api/v1/items/${work}/links`, { rel: 'came-from', target: key })).status).toBe(200);
    expect((await as('ada')('POST', `/api/v1/workspaces/${slug}/documents`, { yaml: `title: The ${OWN} plan\nviews: []\n` })).status).toBe(201);
    const file = (await attach(t.ctx, ada.principal, key, { name: `${OWN}.txt`, contentType: 'text/plain', body: new TextEncoder().encode(OWN) }, k())).file!;
    await note(t.ctx, ada.principal, key, `Mind the ${OWN}.`, k(), { files: [file] });
    await note(t.ctx, ada.principal, key, 'By Friday.', k(), { audience: 'public' });

    const said: Record<string, string> = {};
    const read = async (path: string, headers: Record<string, string> = {}): Promise<number> => {
      const r = await t.app.request(path, { headers: { ...bob.headers, ...headers } });
      said[`${path}${Object.keys(headers).join('')}`] = await r.text();
      return r.status;
    };
    for (const headers of [{}, { [PAGE_HEADER]: '1' }] as const) expect(await read(`/w/${slug}/work/${key}`, headers)).toBe(200);
    for (const part of ['', '/history', '/notes', '/moves']) expect([part, await read(`/api/v1/items/${key}${part}`)]).toEqual([part, 200]);
    expect(await read(`/api/v1/items/${key}/files/${file}`)).toBe(404);
    for (const hid of [task, work, other]) for (const path of [`/w/${slug}/work/${hid}`, ...['', '/history', '/notes', '/moves'].map((x) => `/api/v1/items/${hid}${x}`)]) expect([path, await read(path)]).toEqual([path, 404]);
    for (const path of [`/api/v1/workspaces/${slug}`, `/api/v1/workspaces/${slug}/documents`]) expect([path, (await read(path)) >= 403]).toEqual([path, true]);
    // The space's own page is the person's goals to their manager (VAN-3108), and holds none of its work.
    for (const tab of ['', '?tab=work', '?tab=docs', '?tab=journal']) await read(`/w/${slug}${tab}`, { [PAGE_HEADER]: '1' });
    for (const path of [`/w/${slug}`, `/api/v1/items?workspace=${slug}&publicly=true`, '/api/v1/changes?after=0&limit=500', '/search?q=price', '/inbox?tab=requests', '/']) expect([path, (await read(path)) < 404]).toEqual([path, true]);
    const his = await agent(t, bob.headers);
    const list = `${slug}/work/requests`;
    for (const at of [key, ...['notes', 'history', 'links', 'files', 'parts', 'path', 'runs'].map((x) => `${key}#${x}`), task, work, other, list, `${slug}/work/tasks`]) said[`text ${at}`] = (await his.attempt('vantage_read', { addresses: [at] })).text;
    for (const at of [key, task, slug, list, `${slug}/work/tasks`, '@me#requests']) said[`outline ${at}`] = (await his.attempt('vantage_outline', { address: at })).text;
    for (const query of [OWN, 'price', 'shop']) said[`found by ${query}`] = (await his.attempt('vantage_find', { query })).text.replaceAll(`"${OWN}"`, '').replaceAll(`'${OWN}'`, '');
    for (const q of [OWN, 'price']) said[`palette ${q}`] = JSON.stringify(((r) => ({ ...r, q: '', query: '' }))((await paletteSearch(t.ctx, bob.principal, q)) as object));
    // What answers a request before it is filed holds none of the person's own words.
    const answers = await as('bob')('POST', `/api/v1/requests/${slug}/answers`, { title: `A ${OWN} price list`, body: `The ${OWN} shop needs one.` });
    expect([answers.status, answers.text.includes(key)]).toEqual([200, true]);
    said['answers'] = answers.text;
    for (const at of ['request', `request/${slug}`]) said[`text ${at}`] = (await his.attempt('vantage_read', { addresses: [at] })).text;
    expect(said['text request']).toContain(`request/${slug}`);
    said['notices'] = JSON.stringify(await t.ctx.db.query('select kind, title, body from notifications where user_id = $1', [bob.principal.userId]));
    expect(Object.entries(said).filter(([, words]) => words.toLowerCase().includes(OWN)).map(([way, words]) => `${way}: ${words.slice(Math.max(0, words.toLowerCase().indexOf(OWN) - 80), words.toLowerCase().indexOf(OWN) + 40)}`)).toEqual([]);
    // The words, the reply, and where it stands reach him.
    for (const way of [`/w/${slug}/work/${key}`, `/api/v1/items/${key}`, `text ${key}`, 'outline @me#requests', 'found by price']) expect([way, said[way]!.includes('A price list')]).toEqual([way, true]);
    expect(said[`/api/v1/items/${key}/notes`]).toContain('By Friday.');
    expect((await frameOf(t, bob.headers)).shell.stakes).toBeUndefined();

    // A new manager reads nothing the last one asked, and the last one files no more and still reads their own.
    await replaceManagers(t.ctx.db, t.made.orgId, [{ person: ['ada@example.com'], manager: ['cy@example.com'] }]);
    expect([(await as('cy')('GET', `/api/v1/items/${key}`)).status, (await as('bob')('GET', `/api/v1/items/${key}`)).status]).toEqual([404, 200]);
    expect([(await as('cy')('GET', `/request/${slug}`)).status, (await as('bob')('GET', `/request/${slug}`)).status]).toEqual([200, 403]);
    expect(await t.ctx.db.query('select 1 from filers where workspace_id = $1', [wsId])).toEqual([]);
  });

  test('has the person accept it with the work it names, decline it with a reason, or resolve it as already done, from their Inbox', async () => {
    const { t, slug, as, filed, move } = await seeded();
    const [yes, no, done] = [await filed('bob', 'A price list', { labels: { type: 'change' } }), await filed('bob', 'A gift page'), await filed('bob', 'A sales page')];
    // Each waits in the person's Inbox, as from their manager.
    expect((await readDesk(t.ctx, t.made.ada.principal, (s) => s)).desk.rows.map((r) => r.key).sort()).toEqual([yes, no, done].sort());
    expect((await as('ada')('GET', `/api/v1/items/${yes}`)).text).toContain('"stands":"manager"');
    // The manager answers none of it for them.
    for (const to of ['accepted', 'declined', 'resolved']) expect([to, (await move('bob', yes, { to, note: 'Do it.' })).text]).toEqual([to, expect.stringContaining('is for author or owner')]);

    // An accept names the work; a decline and a resolve say why.
    for (const [key, to] of [[yes, 'accepted'], [no, 'declined'], [done, 'resolved']] as const) expect([to, (await move('ada', key, { to })).status]).toEqual([to, 409]);
    const work = (await as('ada')('PUT', '/api/v1/items', { kind: `${slug}/work`, title: 'Write the prices down' })).body['key'] as string;
    expect((await as('ada')('POST', `/api/v1/items/${work}/links`, { rel: 'came-from', target: yes })).status).toBe(200);
    expect([(await move('ada', yes, { to: 'accepted' })).status, (await move('ada', no, { to: 'declined', note: 'We sell no gifts.' })).status, (await move('ada', done, { to: 'resolved', note: 'It went out on Monday.' })).status]).toEqual([200, 200, 200]);

    const rows = new Map((await askedBy(t.ctx, t.made.bob.principal)).rows.map((r) => [r.key, r]));
    expect([rows.get(yes)?.cls, rows.get(no)?.cls, rows.get(done)?.cls]).toEqual(['in-progress', 'parked', 'done']);
    expect([rows.get(no)?.note?.text, rows.get(done)?.note?.text]).toEqual(['We sell no gifts.', 'It went out on Monday.']);
    // The work itself stays the person's.
    expect((await as('bob')('GET', `/w/${slug}/work/${yes}`)).text).not.toContain('Write the prices down');
  });

  test('takes in no request by a move unless its manager asked it, and says its one group in its settings and its outline', async () => {
    const { t, slug, as, filed } = await seeded();
    await filed('bob', 'A price list');
    expect((await as('ada')('POST', '/api/v1/workspaces', { name: 'Shop', slug: 'shop' })).status).toBe(201);
    expect((await as('ada')('POST', '/api/v1/workspaces/shop/documents', { yaml: 'title: Shop requests\nkind: { prefix: ASK, name: Shop requests, base: request }\nviews: []\n' })).status).toBe(201);
    const ask = async (who: Who) => (await as(who)('PUT', '/api/v1/items', { kind: 'ASK', title: `A feed for ${who}`, labels: { type: 'change' } })).body['key'] as string;
    const [dans, bobs] = [await ask('dan'), await ask('bob')];
    expect((await as('ada')('PUT', '/api/v1/items', { item: dans, kind: `${slug}/requests` })).status).toBe(403);
    const moved = await as('ada')('PUT', '/api/v1/items', { item: bobs, kind: `${slug}/requests` });
    expect([moved.status, moved.text]).toEqual([201, expect.stringContaining('was sent on to')]);
    expect((await as('ada')('GET', `/api/v1/items/${bobs}`)).text).toContain('"private":true');
    const lanes = (await spaceSettings(t, slug, t.made.ada.headers)).lanes!;
    expect([lanes.person, lanes.owner, lanes.list.map((l) => [l.name, l.rest ?? false])]).toEqual([true, false, [['Manager', false]]]);
    expect((await (await agent(t, t.made.ada.headers)).attempt('vantage_outline', { address: slug })).text).toContain("lanes, highest first: Manager (the person's manager; not weighed)");
  });
});
