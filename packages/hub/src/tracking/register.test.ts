import { describe, expect, test } from 'bun:test';
import { headVersionOf, world } from '../testing.ts';
import { silentLogger } from '../log.ts';
import { kindNamed } from './kinds.ts';
import { relayKinds } from './register.ts';
import { link, move, put } from './write.ts';

/** A team's work, built on the shipped work item, with a label and a role of its own. */
const BASE = `title: Shop work
kind:
  prefix: SW
  name: Shop work
  base: work-item
  labels: [{ name: area, type: choice, choices: [api, web] }]
  roles: { reviewer: [lead@example.com] }
  parts: [SW]
views: []
`;

/** A kind drawn from scratch, with a lifecycle of its own and no base. */
const DRAWN = (extra = '') => `title: Requests
kind: { prefix: REQ, name: Requests, base: work-item, labels: [{ name: cost, type: number }], lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How a request moves
    states:
      - { id: asked, text: Asked, class: not-started }
${extra}      - { id: done, text: Done, class: done }
    moves:
      - { from: asked, to: done, label: finish }
`;


const kinds = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const wsOf = async (h: Record<string, string>) => ((await t.json('/api/v1/workspaces', { headers: h })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const adaWs = await wsOf(ada.headers);
  const bobWs = await wsOf(bob.headers);
  const save = async (who: { headers: Record<string, string> }, ws: string, yaml: string, slug?: string) => {
    const r = slug ? await t.json(`/api/v1/workspaces/${ws}/documents/${slug}`, { method: 'PUT', headers: who.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(t, ws, slug) }) }) : await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: who.headers, body: JSON.stringify({ yaml }) });
    return { status: r.status, message: String(r.body['message'] ?? r.body['error'] ?? JSON.stringify(r.body)), slug: (r.body['document'] as { slug?: string } | undefined)?.slug ?? '' };
  };
  const base = await save(ada, adaWs, BASE);
  expect(base.status).toBe(201);
  return { ada, adaWs, base, bob, bobWs };
});

async function seeded() {
  const t = await kinds();
  const { ada, adaWs, base, bob, bobWs } = t.made;
  const wsOf = async (h: Record<string, string>) => ((await t.json('/api/v1/workspaces', { headers: h })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const save = async (who: { headers: Record<string, string> }, ws: string, yaml: string, slug?: string) => {
    const r = slug ? await t.json(`/api/v1/workspaces/${ws}/documents/${slug}`, { method: 'PUT', headers: who.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(t, ws, slug) }) }) : await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: who.headers, body: JSON.stringify({ yaml }) });
    return { status: r.status, message: String(r.body['message'] ?? r.body['error'] ?? JSON.stringify(r.body)), slug: (r.body['document'] as { slug?: string } | undefined)?.slug ?? '' };
  };
  const grant = async () => {
    const id = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [adaWs]))[0]!.id;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'viewer')", [ada.principal.orgId, id, bob.principal.userId]);
  };
  const def = async (prefix: string) => (await kindNamed(t.ctx.db, ada.principal.orgId, prefix))!.definition;
  return { t, ada, bob, adaWs, bobWs, save, grant, def, baseSlug: base.slug };
}

describe('a kind built on another kind', () => {
  test('takes its labels, roles, parts, and lifecycle, from a space the writer can read', async () => {
    const s = await seeded();
    const yaml = `title: Checkout work\nkind:\n  prefix: CW\n  name: Checkout work\n  base: SW\n  labels: [{ name: points, type: number }]\n  roles: { tester: [team:qa] }\nviews: []\n`;
    // Bob cannot open Ada's workspace, so her kind is no base of his.
    const hidden = await s.save(s.bob, s.bobWs, yaml);
    expect(hidden.status).toBe(400);
    expect(hidden.message).toContain('builds on SW, which is no kind you can read');
    await s.grant();
    expect((await s.save(s.bob, s.bobWs, yaml)).status).toBe(201);
    const cw = await s.def('CW');
    expect(cw.base).toBe('SW');
    expect(cw.root).toBe('work-item');
    expect(cw.labels.map((l) => l.name)).toEqual(['type', 'feature', 'domain', 'due', 'size', 'priority', 'shelf', 'start', 'area', 'points']);
    expect(Object.keys(cw.roles).sort()).toEqual(['reviewer', 'tester']);
    expect(cw.parts).toEqual(['SW']);
    expect(cw.drawnIn).toEqual({ view: 'lifecycle', shipped: 'work-item' });
    expect(cw.states.map((x) => x.id)).toEqual((await s.def('SW')).states.map((x) => x.id));
  });

  test('a chain of bases that ends at a kind built on nothing is refused', async () => {
    const s = await seeded();
    expect((await s.save(s.ada, s.adaWs, DRAWN().replace("base: work-item, ", ""))).status).toBe(201);
    // A kind that builds on nothing ends no chain at a shipped kind.
    const loose = await s.save(s.ada, s.adaWs, `title: Small requests\nkind: { prefix: SR, name: Small requests, base: REQ }\nviews: []\n`);
    expect(loose.status).toBe(400);
    expect(loose.message).toContain('whose chain ends at ada/requests, which builds on nothing');
  });

  test('a loop of bases is refused', async () => {
    const s = await seeded();
    expect((await s.save(s.ada, s.adaWs, `title: Checkout work\nkind: { prefix: CW, name: Checkout work, base: SW }\nviews: []\n`)).status).toBe(201);
    const loop = await s.save(s.ada, s.adaWs, BASE.replace('base: work-item', 'base: CW'), s.baseSlug);
    expect(loop.status).toBe(400);
    expect(loop.message).toContain('Shop work builds on ada/checkout-work builds on ada/shop-work is a loop');
    const self = await s.save(s.ada, s.adaWs, BASE.replace('base: work-item', 'base: SW'), s.baseSlug);
    expect(self.message).toContain('is a loop');
  });
});

describe('a change to a base reaches every kind built on it', () => {
  const CW = `title: Checkout work\nkind: { prefix: CW, name: Checkout work, base: SW }\nviews: []\n`;
  const TW = `title: Till work\nkind: { prefix: TW, name: Till work, base: CW }\nviews: []\n`;

  test('a label the base gains reaches the kinds built on it, down the chain', async () => {
    const s = await seeded();
    for (const y of [CW, TW]) expect((await s.save(s.ada, s.adaWs, y)).status).toBe(201);
    expect((await s.save(s.ada, s.adaWs, BASE.replace('choices: [api, web] }', 'choices: [api, web] }, { name: risk, type: text }'), s.baseSlug)).status).toBe(200);
    expect((await s.def('CW')).labels.map((l) => l.name)).toContain('risk');
    expect((await s.def('TW')).labels.map((l) => l.name)).toContain('risk');
    expect(await relayKinds(s.t.ctx.db, silentLogger)).toBe(0);
  });

  test('a change that drops a state an item of a dependent kind is in is refused, naming the kind and the item', async () => {
    const s = await seeded();
    const p = s.ada.principal;
    expect((await s.save(s.ada, s.adaWs, DRAWN('      - { id: review, text: In review, class: in-progress }\n').replace('to: done, label: finish }', 'to: review, label: send }\n      - { from: review, to: done, label: finish }'))).status).toBe(201);
    expect((await s.save(s.ada, s.adaWs, `title: Big requests\nkind: { prefix: BR, name: Big requests, base: REQ }\nviews: []\n`)).status).toBe(201);
    expect((await s.def('BR')).drawnIn).toEqual({ view: 'flow', kind: 'REQ' });
    await put(s.t.ctx, p, { kind: 'BR', title: 'A new till' }, 'p1');
    await move(s.t.ctx, p, 'ADA-1', { to: 'review' }, 'm1');
    const slug = (await s.t.ctx.db.query<{ slug: string }>("select d.slug from documents d join item_kinds k on k.document_id = d.id where k.id = (select kind_id from key_codes where code = 'REQ')"))[0]!.slug;
    const r = await s.save(s.ada, s.adaWs, DRAWN(), slug);
    expect(r.status).toBe(400);
    expect(r.message).toContain('kind ada/big-requests has 1 item(s) in state review (ADA-1)');
    expect((await s.def('REQ')).states.map((x) => x.id)).toContain('review');
  });

  test('a change that drops a label a dependent kind relies on is refused, and so is dropping the base', async () => {
    const s = await seeded();
    const needs = `title: Costed requests\nkind: { prefix: CR, name: Costed requests, base: REQ, lifecycle: flow }\nviews:\n  - id: flow\n    kind: lifecycle\n    title: How it moves\n    states:\n      - { id: asked, text: Asked, class: not-started }\n      - { id: done, text: Done, class: done }\n    moves:\n      - { from: asked, to: done, label: finish, needs: [label:cost] }\n`;
    expect((await s.save(s.ada, s.adaWs, DRAWN())).status).toBe(201);
    expect((await s.save(s.ada, s.adaWs, needs)).status).toBe(201);
    const slug = (await s.t.ctx.db.query<{ slug: string }>("select d.slug from documents d join item_kinds k on k.document_id = d.id where k.id = (select kind_id from key_codes where code = 'REQ')"))[0]!.slug;
    const r = await s.save(s.ada, s.adaWs, DRAWN().replace(', labels: [{ name: cost, type: number }]', ''), slug);
    expect(r.status).toBe(400);
    expect(r.message).toContain('kind ada/costed-requests: the move from asked to done needs label cost, which kind Costed requests does not have');
    const gone = await s.save(s.ada, s.adaWs, 'title: Requests\nviews: []\n', slug);
    expect(gone.status).toBe(400);
    expect(gone.message).toContain('kinds ada/costed-requests build on ada/requests, so it keeps its kind block');
  });

  test('at start the hub takes an item out of a state its shipped base retired, back to where it was asked, its question still open (VAN-3137)', async () => {
    const s = await seeded();
    const p = s.ada.principal;
    await put(s.t.ctx, p, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    await move(s.t.ctx, p, 'ADA-1', { to: 'doing' }, 'm1');
    // As the item stood before VAN-3137: parked in waiting by the move a question made in review.
    await s.t.ctx.db.query(`update item_events set data = data || '{"from": "review", "to": "waiting", "question": true, "note": "Which region holds the cache?"}' where type = 'moved'`);
    await s.t.ctx.db.query("update item_rows set state = 'waiting'");
    await relayKinds(s.t.ctx.db, silentLogger);
    const [row] = await s.t.ctx.db.query<{ state: string; questions: { text: string; by: string }[] }>("select state, questions from item_rows where key = 'ADA-1'");
    // Back in review, where it was asked, not doing, where the base's map would send it.
    expect(row!.state).toBe('review');
    expect(row!.questions.map((q) => [q.text, q.by])).toEqual([['Which region holds the cache?', p.userId]]);
    // A second start finds nothing left to move.
    await relayKinds(s.t.ctx.db, silentLogger);
    expect((await s.t.ctx.db.query<{ n: number }>("select count(*)::int as n from item_events where type = 'asked'"))[0]!.n).toBe(1);
  });

  test('deleting a kind document drops the kind, and is refused with a plain answer while the kind has items', async () => {
    const s = await seeded();
    const slug = s.baseSlug;
    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Keep me' }, 'p1');
    const kept = await s.t.json(`/api/v1/workspaces/${s.adaWs}/documents/${slug}`, { method: 'DELETE', headers: s.ada.headers });
    expect(kept.status).toBe(400);
    expect(String(kept.body['message'] ?? kept.body['error'])).toContain('defines kind ada/shop-work, which has 1 item(s)');
    const empty = await s.save(s.ada, s.adaWs, `title: Empty work\nkind: { prefix: EW, name: Empty work, base: work-item }\nviews: []\n`);
    expect((await s.t.app.request(`/api/v1/workspaces/${s.adaWs}/documents/${empty.slug}`, { method: 'DELETE', headers: s.ada.headers })).status).toBeLessThan(300);
    expect(await kindNamed(s.t.ctx.db, s.ada.principal.orgId, 'EW')).toBeUndefined();
  });
});

/** The one pass over requests accepted when accepting closed them (VAN-3155): it moves history on a live hub, and tells nobody. */
describe('a release that keeps requests open settles the old accepted ones quietly', () => {
  test('one whose work is closed, or that named none, is resolved; one whose work is open stays under way; nobody is told', async () => {
    const s = await seeded();
    const p = s.ada.principal;
    expect((await s.save(s.ada, s.adaWs, 'title: Asks\nkind: { prefix: ASK, name: Asks, base: request }\nviews: []\n')).status).toBe(201);
    for (const [i, title] of ['Shipped ask', 'Open ask', 'Bare ask'].entries()) await put(s.t.ctx, p, { kind: 'ASK', title }, `a${i}`);
    for (const [i, [title, from]] of ([['Shipped work', 'ADA-1'], ['Open work', 'ADA-2']] as const).entries()) {
      const w = (await put(s.t.ctx, p, { kind: 'SW', title }, `w${i}`)).key;
      await link(s.t.ctx, p, w, { rel: 'came-from', target: from }, `l${i}`);
    }
    await move(s.t.ctx, p, 'ADA-4', { to: 'done', note: 'Shipped.' }, 'm1');
    // As an older release left them: accepted, and done.
    await s.t.ctx.db.query("update item_rows set state = 'accepted', class = 'done' where key in ('ADA-1', 'ADA-2', 'ADA-3')");
    const told = async () => (await s.t.ctx.db.query<{ n: number }>("select count(*)::int as n from notifications where kind = 'request'"))[0]!.n;
    const before = await told();
    await relayKinds(s.t.ctx.db, silentLogger);
    const at = async (key: string) => (await s.t.ctx.db.query<{ state: string; class: string }>('select state, class from items where key = $1', [key]))[0]!;
    expect(await at('ADA-1')).toEqual({ state: 'resolved', class: 'done' });
    expect(await at('ADA-2')).toEqual({ state: 'accepted', class: 'in-progress' });
    expect(await at('ADA-3')).toEqual({ state: 'resolved', class: 'done' });
    expect(await told()).toBe(before);
    // It runs once: a second start moves nothing more, and the open one waits on its work.
    await relayKinds(s.t.ctx.db, silentLogger);
    expect(await at('ADA-2')).toEqual({ state: 'accepted', class: 'in-progress' });
    await move(s.t.ctx, p, 'ADA-5', { to: 'done', note: 'Shipped.' }, 'm2');
    expect(await at('ADA-2')).toEqual({ state: 'resolved', class: 'done' });
    // Its card names the release that carries the work it became, which another hub's connector waits on.
    for (const [i, tag, at] of [[0, 'v1.4.0', '2026-03-01'], [1, 'v1.5.0', '2026-03-09']] as const)
      await s.t.ctx.db.query('insert into item_links (item_id, rel, target) values ($1, $2, $3)', [(await s.t.ctx.db.query<{ id: string }>('select id from items where key = $1', [i ? 'ADA-5' : 'ADA-4']))[0]!.id, 'proof', `release:github.com/example/shop@${tag}@${at}T09:00:00.000Z@0123456789abcdef`]);
    const card = (await s.t.json('/api/v1/items/ADA-2?fields=release', { headers: s.ada.headers })).body['card'];
    expect(card).toEqual({ key: 'ADA-2', release: { repository: 'github.com/example/shop', tag: 'v1.5.0' } });
  });
});
