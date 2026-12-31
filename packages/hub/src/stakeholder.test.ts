/** A stakeholder of a space (VAN-3155 point 13) reads its queue and its roadmap in the public view on every way out, and every write but filing and watching is refused by name. */
import { describe, expect, test } from 'bun:test';
import { frameOf, headVersionOf, pageModel, spaceSettings, world } from './testing.ts';
import { accessibleWorkspaces } from './authz.ts';
import { laneOf, stakeholdersIn } from './filers.ts';
import { access, reachOf } from './governance/access.ts';
import { grantUser } from './library/invites.ts';
import { agent } from './mcp/testing.ts';
import { paletteSearch } from './palette/search.ts';
import { replaceManagers } from './people/managers.ts';
import { audienceLines, syncAccess } from './scopes/access.ts';
import { find } from './tracking/read.ts';
import { attach, link, note, put } from './tracking/write.ts';
import { PAGE_HEADER } from './web/app-paths.ts';

/** In every word the team keeps to itself. */
const TEAM = 'zebra';
/** What every refusal to a stakeholder says. */
const NAMED = 'you are a stakeholder of Shop';

// Every item of the space takes its first kind's prefix: ASK-1 and ASK-2 are requests, ASK-3 the roadmap's, ASK-4 the team's work.
const KINDS = [
  'title: Shop requests\nkind: { prefix: ASK, name: Shop requests, base: request }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item, parts: [SW] }\nviews: []\n',
  `title: The ${TEAM} runbook\nviews: []\n`,
];

const shop = world(async (t) => {
  // ada runs the shop, bob is its stakeholder, cy files there, and dan reads it.
  const [ada, bob, cy, dan, eve] = [await t.bearer('ada', { admin: true }), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('dan'), await t.bearer('eve')];
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop', slug: 'shop' }) })).body as { id: string };
  for (const yaml of KINDS) expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  // The door every space opens to the organization is shut, so what bob reads he reads as a stakeholder.
  await t.ctx.db.query("delete from filers where workspace_id = $1 and subject_kind = 'org'", [ws.id]);
  const set = await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bob@example.com', role: 'stakeholder' }, { who: 'cy@example.com', role: 'filer' }, { who: 'dan@example.com', role: 'viewer' }] }) });
  expect(set.status).toBe(200);
  let n = 0;
  const k = () => `seed${n++}`;
  const { ctx } = t;
  await put(ctx, cy.principal, { kind: 'ASK', title: 'A refund page', labels: { type: 'change' }, body: 'Shoppers ask for one.' }, k());
  await put(ctx, cy.principal, { kind: 'ASK', title: `A private ${TEAM} matter`, private: true, body: 'Mine alone.' }, k());
  await put(ctx, ada.principal, { kind: 'PLAN', title: 'Refunds without a call', body: `Shoppers get their money back alone.\n\n## For the agent\n\nThe ${TEAM} table.` }, k());
  await put(ctx, ada.principal, { kind: 'SW', title: `Build the ${TEAM} table`, body: 'The plan.' }, k());
  await link(ctx, ada.principal, 'ASK-1', { rel: 'proof', target: 'ASK-3' }, k());
  const [runbook] = await ctx.db.query<{ slug: string }>("select slug from documents where slug like '%runbook'");
  for (const key of ['ASK-1', 'ASK-3']) {
    const file = (await attach(ctx, ada.principal, key, { name: `${TEAM}.txt`, contentType: 'text/plain', body: new TextEncoder().encode(TEAM) }, k())).file!;
    await note(ctx, ada.principal, key, `Mind the ${TEAM} contract.`, k(), { files: [file] });
  }
  await note(ctx, ada.principal, 'ASK-1', 'Card payments too.', k(), { audience: 'public' });
  return { ada, bob, cy, dan, eve, wsId: ws.id, orgId: ada.principal.orgId, runbook: runbook!.slug };
});

/** A body each write takes, by its route, so a refusal is of the caller and never of the shape. A new write names its own here. */
const WRITES: Readonly<Record<string, unknown>> = {
  'POST /items/:item/move': { to: 'done' },
  'POST /items/:item/askers': { person: 'cy@example.com' },
  'POST /items/:item/hold': { person: 'me' },
  'POST /items/:item/release': {},
  'POST /items/:item/abort': { note: 'Stop.' },
  'POST /items/:item/notes': { text: 'Hello.' },
  'PATCH /items/:item/notes/:note': { text: 'Other words.' },
  'POST /items/:item/notes/:note/retract': { reason: 'Wrong.' },
  'POST /items/:item/notes/:note/settle': { outcome: 'Yes.' },
  'POST /items/:item/notes/:note/reopen': {},
  'POST /items/:item/suggest': { move: 'accepted' },
  'POST /items/:item/align': { verdict: 'fits', brief: 'It fits.' },
  'POST /items/:item/runs': { event: 'started', runtime: 'claude-code' },
  'POST /items/:item/answer': { text: 'Yes.' },
  'POST /items/:item/secret': { question: '1', value: 'x' },
  'POST /items/:item/steps/look': { now: true },
  'POST /items/:item/withdraw': { note: 'No longer.' },
  'POST /items/:item/runs/act': { act: 'retry' },
  'POST /items/:item/measure': { value: 1 },
  'POST /items/:item/attest': { points: 1, note: 'Done by hand.' },
  'POST /items/:item/confidence': { level: 'high' },
  'POST /items/:item/checkpoint': { id: 'one' },
  'POST /items/:item/discard': { note: 'Not needed.' },
  'POST /items/:item/restore': {},
  'POST /items/:item/merge': { into: 'ASK-4' },
  'POST /items/:item/holds': { note: 'It holds.' },
  'POST /items/:item/ticks': { criterion: 1, check: 'Seen.' },
  'POST /items/:item/files': 'bytes',
  'POST /items/:item/showcase': { none: 'Nothing to show.' },
  'DELETE /items/:item/files/:id': { note: 'Wrong file.' },
  'POST /items/:item/links': { rel: 'relates-to', target: 'ASK-1' },
  'DELETE /items/:item': { reason: 'Gone.' },
  'POST /items/:item/rule': { rule: 'one' },
  'POST /items/:item/summary': {},
  'POST /items/:item/start': {},
  'POST /cards/:item/explain': { card: 'one' },
  'POST /cards/:item/back': { card: 'one' },
  'POST /cards/:item/read': { card: 'one', pass: true, why: 'Clear.' },
  'POST /approvals/card/:item': { question: 'one', option: 'Yes' },
  'POST /desk/feedback/:item': new URLSearchParams({ rows: JSON.stringify([{ problem: 'broken', comment: 'It broke.' }]) }),
  'POST /insights/:item/settle': { keep: 'It holds.' },
};
/** The writes no person's standing opens: a Platform admin's, and a runtime's. Their refusal names whose they are. */
const OTHERS: Readonly<Record<string, string>> = { 'DELETE /items/:item': 'Platform admin required', 'POST /cards/:item/read': 'Platform admin required', 'POST /items/:item/runs': 'as its agent or its module' };

describe('a stakeholder of a space', () => {
  test('reads every open request and roadmap item in public on every way out, and no word of the team, no private request, no other kind, and no document', async () => {
    const t = await shop();
    const { bob, wsId, orgId, runbook } = t.made;
    const said: Record<string, string> = {};
    const read = async (name: string, path: string, headers: Record<string, string> = {}): Promise<number> => {
      const r = await t.app.request(path, { headers: { ...bob.headers, ...headers } });
      said[name] = await r.text();
      return r.status;
    };
    for (const key of ['ASK-1', 'ASK-3']) {
      expect([key, await read(`${key} page`, `/w/shop/work/${key}`)]).toEqual([key, 200]);
      expect([key, await read(`${key} page model`, `/w/shop/work/${key}`, { [PAGE_HEADER]: '1' })]).toEqual([key, 200]);
      for (const part of ['', '/history', '/notes', '/moves']) expect([key, part, await read(`${key} api${part}`, `/api/v1/items/${key}${part}`)]).toEqual([key, part, 200]);
      const file = (await t.ctx.db.query<{ id: string }>('select f.id from item_files f join items i on i.id = f.item_id where i.key = $1', [key]))[0]!.id;
      for (const view of ['', '/view']) expect(await read(`${key} its file${view}`, `/api/v1/items/${key}/files/${file}${view}`)).toBe(404);
      for (const path of ['/measure', '/ended', '/templates', '/features', '/summary']) expect([path, await read(`${key} ${path}`, `/api/v1/items/${key}${path}`)]).not.toEqual([path, 200]);
    }
    for (const key of ['ASK-2', 'ASK-4']) {
      expect([key, await read(`${key} page`, `/w/shop/work/${key}`)]).toEqual([key, 404]);
      for (const part of ['', '/history', '/notes', '/moves', '/files/x']) expect([key, part, await read(`${key} api${part}`, `/api/v1/items/${key}${part}`)]).toEqual([key, part, 404]);
    }
    expect(await read('list', '/api/v1/items?workspace=shop&publicly=true')).toBe(200);
    expect(await read('feed', '/api/v1/changes?after=0&limit=500')).toBe(200);
    expect(await read('space page', '/w/shop')).toBe(200);
    expect(await read('search page', '/search?q=refund')).toBe(200);
    // Everything else of the space is closed, and says why.
    for (const path of ['/api/v1/workspaces/shop', '/api/v1/workspaces/shop/documents', `/api/v1/workspaces/shop/documents/${runbook}`]) {
      expect([path, await read(path, path)]).toEqual([path, 403]);
      expect(said[path]).toContain(NAMED);
    }
    const his = await agent(t, bob.headers);
    for (const at of ['ASK-1', 'ASK-1#notes', 'ASK-1#history', 'ASK-1#links', 'ASK-1#files', 'ASK-3', 'ASK-3#notes', 'ASK-3#history', 'ASK-3#links', 'ASK-3#files', 'ASK-3#parts', 'ASK-3#path', 'ASK-3#runs', 'ASK-2', 'ASK-4', `shop/${runbook}`]) said[`text ${at}`] = (await his.attempt('vantage_read', { addresses: [at] })).text.replaceAll(runbook, '');
    for (const at of ['ASK-1', 'ASK-3', 'ASK-4', 'shop', 'ASK', 'PLAN']) said[`outline ${at}`] = (await his.attempt('vantage_outline', { address: at })).text;
    for (const query of [TEAM, 'refund', 'contract']) said[`found by ${query}`] = (await his.attempt('vantage_find', { query })).text.replaceAll(`"${TEAM}"`, '').replaceAll(`'${TEAM}'`, '');
    for (const q of [TEAM, 'refund']) said[`palette ${q}`] = JSON.stringify(((r) => ({ ...r, q: '', query: '' }))(await paletteSearch(t.ctx, bob.principal, q) as object));
    said['notices'] = JSON.stringify(await t.ctx.db.query('select kind, title, body from notifications where user_id = $1', [bob.principal.userId]));

    const leaks = Object.entries(said).filter(([, words]) => words.toLowerCase().includes(TEAM)).map(([way, words]) => `${way}: ${words.slice(Math.max(0, words.toLowerCase().indexOf(TEAM) - 80), words.toLowerCase().indexOf(TEAM) + 40)}`);
    expect(leaks).toEqual([]);
    for (const way of ['ASK-1 page', 'ASK-1 api', 'text ASK-1', 'space page', 'found by refund']) expect([way, said[way]!.includes('A refund page')]).toEqual([way, true]);
    for (const way of ['ASK-3 page', 'ASK-3 api', 'text ASK-3', 'space page', 'found by refund']) expect([way, said[way]!.includes('Refunds without a call')]).toEqual([way, true]);
    expect(said['ASK-1 api/notes']).toContain('Card payments too.');
    expect(said['text ASK-3']).toContain('1 person asked for it');
    expect((await find(t.ctx, bob.principal, { workspaces: [wsId], publicly: true })).rows.map((r) => r.key).sort()).toEqual(['ASK-1', 'ASK-3']);
    // Nothing that reads the roles of a space takes him for one of its readers.
    expect((await accessibleWorkspaces(t.ctx.db, bob.principal)).some((w) => w.id === wsId)).toBe(false);
    expect(await t.ctx.db.query('select 1 from grants where org_id = $1 and workspace_id = $2 and subject_id = $3', [orgId, wsId, bob.principal.userId])).toEqual([]);
  });

  test('is refused by name on every write to an item, and on a new item, a document, and the space', async () => {
    const t = await shop();
    const { bob, runbook } = t.made;
    const noted = (await t.ctx.db.query<{ id: string }>("select max(e.id)::text as id from item_events e join items i on i.id = e.item_id where i.key = 'ASK-3' and e.type = 'note'"))[0]!.id;
    const served = [...new Set(t.app.routes.filter((r) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method) && r.path.includes('/:item')).map((r) => `${r.method} ${r.path.replace('/api/v1', '')}`))].sort();
    expect(served).toEqual(Object.keys(WRITES).sort());
    const before = await t.ctx.db.query('select count(*)::int as n from item_events');
    const through: string[] = [];
    for (const key of ['ASK-3', 'ASK-1']) {
      for (const [route, body] of Object.entries(WRITES)) {
        const [method, path] = route.split(' ') as [string, string];
        const at = `/api/v1${path.replace(':item', key).replace(':note', noted || '1').replace(':id', 'x')}${path.endsWith('/files') ? '?name=a.txt' : ''}`;
        const r = await t.app.request(at, { method, headers: { ...bob.headers, ...(body instanceof URLSearchParams ? { 'content-type': 'application/x-www-form-urlencoded' } : { 'content-type': 'application/json' }), 'idempotency-key': `${key}${route}` }, body: body instanceof URLSearchParams ? body.toString() : typeof body === 'string' ? body : JSON.stringify(body) });
        const said = await r.text();
        if (r.status !== 403 || !said.includes(OTHERS[route] ?? NAMED)) through.push(`${key} ${route}: ${r.status} ${said.slice(0, 160)}`);
      }
    }
    expect(through).toEqual([]);

    const send = async (method: string, path: string, body: unknown) => t.app.request(`/api/v1${path}`, { method, headers: { ...bob.headers, 'content-type': 'application/json', 'idempotency-key': `${method}${path}${JSON.stringify(body).slice(0, 40)}` }, body: JSON.stringify(body) });
    for (const [method, path, body] of [
      ['PUT', '/items', { kind: 'SW', title: 'Some work' }],
      ['PUT', '/items', { kind: 'PLAN', title: 'A plan' }],
      ['PUT', '/items', { item: 'ASK-3', title: 'Other words' }],
      ['PUT', '/items', { item: 'ASK-1', title: 'Other words' }],
      ['POST', '/workspaces/shop/documents', { yaml: 'title: Mine\nviews: []\n' }],
      ['PUT', `/workspaces/shop/documents/${runbook}`, { yaml: 'title: Mine\nviews: []\n', expectedVersion: await headVersionOf(t, 'shop', runbook) }],
      ['DELETE', `/workspaces/shop/documents/${runbook}`, {}],
      ['PATCH', '/workspaces/shop', { name: 'Mine' }],
      ['PUT', '/workspaces/shop/members', { members: [{ who: 'bob@example.com', role: 'author' }] }],
      ['POST', '/workspaces/shop/grants', { role: 'viewer', subjectKind: 'user', subjectId: bob.principal.userId }],
    ] as const) {
      const r = await send(method, path, body);
      const said = await r.text();
      expect([method, path, r.status, said.includes(NAMED) || said]).toEqual([method, path, 403, true]);
    }
    const his = await agent(t, bob.headers);
    for (const [tool, input] of [
      ['vantage_item', { actions: [{ item: 'ASK-3', claim: true }] }],
      ['vantage_item', { actions: [{ item: 'ASK-1', move: 'accepted' }] }],
      ['vantage_patch', { edits: [{ address: 'ASK-3', old: 'money', new: 'cash' }] }],
      ['vantage_write', { writes: [{ address: 'shop/mine', text: 'title: Mine\nviews: []\n' }] }],
    ] as const) expect([tool, (await his.attempt(tool, input)).text]).toEqual([tool, expect.stringContaining(NAMED)]);
    expect(await t.ctx.db.query('select count(*)::int as n from item_events')).toEqual(before);
  });

  test('files, watches, and keeps an asker\'s rights on their own request alone, and is told of a watched item in its public words', async () => {
    const t = await shop();
    const { ada, bob } = t.made;
    expect((await put(t.ctx, bob.principal, { kind: 'ASK', title: 'A gift card page' }, 'b1')).line).toContain('created ASK-5');
    await note(t.ctx, bob.principal, 'ASK-5', 'By spring, please.', 'b2');
    await put(t.ctx, bob.principal, { item: 'ASK-5', body: 'Shoppers want to give one.' }, 'b3');
    for (const key of ['ASK-1', 'ASK-3']) expect((await t.json(`/api/v1/items/${key}/hold`, { method: 'POST', headers: { ...bob.headers, 'idempotency-key': `w${key}` }, body: JSON.stringify({ watch: true }) })).status).toBe(200);
    // A watch is no way in to the team's side.
    expect((await t.json('/api/v1/items/ASK-3/notes', { headers: bob.headers })).status).toBe(200);
    expect(JSON.stringify((await t.json('/api/v1/items/ASK-3/notes', { headers: bob.headers })).body)).not.toContain(TEAM);
    await note(t.ctx, ada.principal, 'ASK-3', `The ${TEAM} vendor called.`, 'a1');
    expect(JSON.stringify(await t.ctx.db.query('select title, body from notifications where user_id = $1', [bob.principal.userId]))).not.toContain(TEAM);
    expect((await t.json('/api/v1/items/ASK-1/release', { method: 'POST', headers: { ...bob.headers, 'idempotency-key': 'u' }, body: JSON.stringify({ watch: true }) })).status).toBe(200);
  });

  test('opens the space on its queue, their own requests first and none of them twice, and finds it in the Spaces panel', async () => {
    const t = await shop();
    const { bob, cy, dan } = t.made;
    await put(t.ctx, bob.principal, { kind: 'ASK', title: 'A gift card page' }, 'b1');
    const page = (await pageModel(t, '/w/shop?tab=work', bob.headers, 'stakeholder')).view;
    expect(page.mine.rows.map((r) => r.key)).toEqual(['ASK-5']);
    expect(page.queue.rows.map((r) => r.key)).toEqual(['ASK-1']);
    expect(page.roadmap.flatMap((g) => g.rows).map((r) => [r.key, r.asked])).toEqual([['ASK-3', 1]]);
    expect(page.file).toBe('/request/shop');
    expect((await frameOf(t, bob.headers)).shell.stakes).toEqual([{ slug: 'shop', name: 'Shop' }]);
    // A filer has no such page, and a member keeps the space's own.
    expect((await t.app.request('/w/shop', { headers: cy.headers })).status).toBe(403);
    await expect(pageModel(t, '/w/shop', dan.headers, 'stakeholder')).rejects.toThrow('not stakeholder');
    expect((await frameOf(t, dan.headers)).shell.stakes).toBeUndefined();
  });

  test('holds one role there: a grant and the roster take each other\'s place, and no invite and no sync of the tree puts a grant beside it', async () => {
    const t = await shop();
    const { ada, bob, wsId, orgId } = t.made;
    const roles = async (id: string) => (await t.ctx.db.query<{ role: string }>("select role from grants where workspace_id = $1 and subject_id = $2 union all select role from filers where workspace_id = $1 and subject_id = $2", [wsId, id])).map((r) => r.role);
    const members = (role: string, who = 'bob@example.com') => t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who, role }] }) });
    for (const role of ['viewer', 'stakeholder', 'filer', 'stakeholder', 'author', 'stakeholder']) {
      expect((await members(role)).status).toBe(200);
      expect(await roles(bob.principal.userId)).toEqual([role]);
    }
    // An invite never lowers one, and raises a filer.
    await grantUser(t.ctx.db, orgId, wsId, bob.principal.userId, 'filer');
    expect(await roles(bob.principal.userId)).toEqual(['stakeholder']);
    expect((await t.json('/api/v1/workspaces/shop/invites', { method: 'POST', headers: ada.headers, body: JSON.stringify({ email: 'flo@example.com', role: 'stakeholder' }) })).status).toBe(201);
    expect(await roles((await t.bearer('flo')).principal.userId)).toEqual(['stakeholder']);

    const TREE = 'source: hub\naccess: { viewers: [], programs: [] }\nscopes:\n  - { id: checkout, name: Checkout, kind: team, groups: [checkout-people] }\n  - { id: tills, name: Tills, kind: team, parent: checkout, groups: [till-people] }\nworkspaces:\n  shop: { owner: checkout }\n';
    expect((await members('stakeholder', 'group:checkout-people')).status).toBe(200);
    expect((await members('filer', 'group:till-people')).status).toBe(200);
    await (await agent(t, ada.headers)).call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
    await syncAccess(t.ctx, orgId);
    const teams = new Map((await t.ctx.db.query<{ id: string; external_group: string }>('select id, external_group from teams where org_id = $1', [orgId])).map((r) => [r.external_group, r.id]));
    expect(await roles(teams.get('checkout-people')!)).toEqual(['stakeholder']);
    expect(await roles(teams.get('till-people')!)).toEqual(['author']);
  });

  test("the owner's managers are stakeholders of a team's space, listed on the Members page and in an access review, and of no personal or restricted one", async () => {
    const t = await shop();
    const { ada, bob, cy, dan, eve, wsId, orgId } = t.made;
    const sees = async () => (await find(t.ctx, eve.principal, { workspaces: [wsId], publicly: true })).rows.map((r) => r.key).sort();
    expect(await sees()).toEqual([]);
    // dan manages ada and already reads the space; eve manages dan.
    await replaceManagers(t.ctx.db, orgId, [{ person: ['ada@example.com'], manager: ['dan@example.com'] }, { person: ['dan@example.com'], manager: ['eve@example.com'] }]);
    expect(await sees()).toEqual(['ASK-1', 'ASK-3']);
    expect((await stakeholdersIn(t.ctx.db, orgId, wsId)).map((s) => [s.id, s.manages ?? false])).toEqual([[bob.principal.userId, false], [eve.principal.userId, true]]);
    const listed = (await spaceSettings(t, 'shop', ada.headers)).members!;
    expect(JSON.stringify(listed)).toContain('eve@example.com');
    expect(listed.roles).toEqual(['filer', 'stakeholder', 'viewer', 'author']);
    const review = await access(t.ctx.db, orgId);
    expect(review.grants.filter((g) => g.workspace === 'shop' && g.role === 'stakeholder').map((g) => [g.who, g.manages ?? false])).toEqual([['bob@example.com', false], ['eve@example.com', true]]);
    expect((await reachOf(t.ctx.db, orgId, review, eve.principal.userId))!.workspaces.filter((w) => w.slug === 'shop').map((w) => w.role)).toEqual(['stakeholder']);
    expect((await reachOf(t.ctx.db, orgId, review, dan.principal.userId))!.workspaces.filter((w) => w.slug === 'shop').map((w) => w.role)).toEqual(['viewer']);
    expect((await audienceLines(t.ctx.db, wsId)).filter((l) => l.startsWith('stakeholder'))).toEqual(['stakeholder user bob@example.com (set by hand)', 'stakeholder user eve@example.com (manages its owner)']);
    // A lane that names the stakeholders holds them all, and nobody else.
    expect((await t.json('/api/v1/workspaces/shop', { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ settings: { lanes: [{ name: 'Known', holders: ['stakeholders'], gate: { weigh: true } }, { name: 'Everyone', holders: [], gate: { weigh: true } }] } }) })).status).toBe(200);
    expect(await Promise.all([bob, eve, dan, cy].map(async (who) => (await laneOf(t.ctx.db, wsId, who.principal.userId))?.name))).toEqual(['Known', 'Known', 'Everyone', 'Everyone']);
    // What the space names for them comes first.
    await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'eve@example.com', role: 'viewer' }] }) });
    expect((await stakeholdersIn(t.ctx.db, orgId, wsId)).map((s) => s.id)).toEqual([bob.principal.userId]);
    await t.ctx.db.query('delete from grants where workspace_id = $1 and subject_id = $2', [wsId, eve.principal.userId]);
    for (const change of ["level = 'restricted'", "level = null, kind = 'personal'"]) {
      await t.ctx.db.query(`update workspaces set ${change} where id = $1`, [wsId]);
      expect([change, await sees()]).toEqual([change, []]);
    }
  });
});
