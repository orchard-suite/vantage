import { describe, expect, test } from 'bun:test';
import { headVersionOf, world } from '../testing.ts';
import { silentLogger } from '../log.ts';
import { kindNamed } from './kinds.ts';
import { claimKinds } from './kind-layer.ts';
import { relayKinds, relayShipped } from './register.ts';
import { convertWhole } from './kind-convert.ts';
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

/** Requests: the work item with steps of its own, each other state left out. */
const REQUESTS = `title: Requests
kind:
  prefix: REQ
  name: Requests
  base: work-item
  labels: [{ name: cost, type: number }]
  changes:
    states: [{ id: sent, text: Sent, class: in-progress, after: open }]
    moves: [{ from: open, to: sent, label: send }]
    leave_out: { states: [doing, review, dropped, aside] }
`;

/** A kind that builds on nothing, and so draws its whole lifecycle. */
const LOOSE = `title: Requests
kind: { prefix: REQ, name: Requests, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How a request moves
    states:
      - { id: asked, text: Asked, class: not-started }
      - { id: done, text: Done, class: done }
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
    expect((await s.save(s.ada, s.adaWs, LOOSE)).status).toBe(201);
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
  // The states and moves of `def`, as a person says them.
  const says = (d: Awaited<ReturnType<Awaited<ReturnType<typeof seeded>>['def']>>) => ({ states: d.states.map((x) => x.text), moves: d.moves.map((m) => `${m.from} to ${m.to}: ${m.label}`) });
  const STEPS = `${BASE.replace('views: []\n', '')}  changes:
    states:
      - { id: doing, text: Building }
      - { id: qa, text: In QA, class: in-progress, after: doing }
    moves:
      - { from: doing, to: qa, label: hand to QA }
      - { from: qa, to: review, label: passed }
`;
  /** A kind with steps of its own: one stage renamed, one added, one move narrowed. */
  const OWN = `title: Checkout work
kind:
  prefix: CW
  name: Checkout work
  base: SW
  changes:
    states:
      - { id: review, text: Peer review }
      - { id: security, text: Security check, class: in-progress, after: review }
    moves:
      - { from: review, to: security, label: clear it }
      - { from: security, to: done, label: cleared, who: [owner] }
`;

  test('a stage the base renames, and a stage and a move it gains, reach a kind that changed other stages, and the kinds on that', async () => {
    const s = await seeded();
    for (const y of [OWN, `title: Till work\nkind: { prefix: TW, name: Till work, base: CW, changes: { states: [{ id: done, text: Rung up }] } }\n`]) expect((await s.save(s.ada, s.adaWs, y)).status).toBe(201);
    const before = says(await s.def('CW'));
    expect(before.states).toEqual(['Open', 'Doing', 'Peer review', 'Security check', 'Done', 'Dropped', 'Set aside']);
    expect((await s.save(s.ada, s.adaWs, STEPS, s.baseSlug)).status).toBe(200);
    const after = says(await s.def('CW'));
    expect(after.states).toEqual(['Open', 'Building', 'In QA', 'Peer review', 'Security check', 'Done', 'Dropped', 'Set aside']);
    expect(after.moves).toEqual(expect.arrayContaining([...before.moves, 'doing to qa: hand to QA', 'qa to review: passed']));
    expect(says(await s.def('TW')).states).toEqual(['Open', 'Building', 'In QA', 'Peer review', 'Security check', 'Rung up', 'Dropped', 'Set aside']);
    // A start lays them the same way.
    expect(await relayKinds(s.t.ctx.db, silentLogger)).toBe(0);
  });

  test('a base that takes away a stage a kind changed is refused, naming the kind; one it left out goes with no word', async () => {
    const s = await seeded();
    expect((await s.save(s.ada, s.adaWs, OWN)).status).toBe(201);
    expect((await s.save(s.ada, s.adaWs, `title: Till work\nkind: { prefix: TW, name: Till work, base: SW, changes: { leave_out: { states: [review, doing] } } }\n`)).status).toBe(201);
    const leaves = (id: string) => `${BASE.replace('views: []\n', '')}  changes: { leave_out: { states: [${id}] } }\n`;
    const refused = await s.save(s.ada, s.adaWs, leaves('review'), s.baseSlug);
    expect(refused.status).toBe(400);
    expect(refused.message).toContain('kind ada/checkout-work: kind Checkout work changes state review, which its base does not draw');
    expect((await s.save(s.ada, s.adaWs, leaves('doing'), s.baseSlug)).status).toBe(200);
    expect(says(await s.def('TW')).states).toEqual(['Open', 'Done', 'Dropped', 'Set aside']);
    // A name that is no state of the base is a slip where a person saves it.
    const slip = await s.save(s.ada, s.adaWs, OWN.replace('    moves:\n', '    leave_out: { states: [reveiw] }\n    moves:\n'), 'checkout-work');
    expect(slip.message).toContain('leaves out state reveiw, which SW does not draw');
  });

  test('a whole lifecycle over a base is refused with the changes to write, and one an older release kept is written as them, its steps the same', async () => {
    const s = await seeded();
    const whole = LOOSE.replace('name: Requests,', 'name: Requests, base: SW,');
    const refused = await s.save(s.ada, s.adaWs, whole);
    expect(refused.status).toBe(400);
    expect(refused.message).toContain('leave_out:\n    states: [ open, doing, review, dropped, aside ]');
    expect((await s.save(s.ada, s.adaWs, `title: Requests\nkind: { prefix: REQ, name: Requests, base: SW }\n`)).status).toBe(201);
    // As a release before this one stored it.
    await s.t.ctx.db.query("update versions set yaml = $1 where id = (select head_version_id from documents where slug = 'requests')", [whole]);
    await relayKinds(s.t.ctx.db, silentLogger);
    const before = await s.def('REQ');
    expect(before.drawnIn).toEqual({ view: 'flow' });
    expect(await convertWhole(s.t.ctx)).toBe(1);
    const now = await s.def('REQ');
    expect(says(now)).toEqual(says(before));
    expect(now.drawnIn).toEqual({ view: 'lifecycle', shipped: 'work-item', changed: true });
    expect(await convertWhole(s.t.ctx)).toBe(0);
  });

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

  test('a release that is rolling out keeps its kinds: a process of the one before it lays nothing over them, and one taken back to does', async () => {
    const s = await seeded();
    expect((await s.save(s.ada, s.adaWs, CW)).status).toBe(201);
    const { db, log } = s.t.ctx;
    const newer = async (): Promise<void> => void (await db.query("update item_kinds set definition = jsonb_set(definition, '{states,0,text}', '\"From the next release\"'::jsonb) where document_id is not null"));
    const first = async (): Promise<string> => (await s.def('CW')).states[0]!.text;
    const at = (minute: number): Date => new Date(Date.UTC(2026, 0, 1, 9, minute));
    await claimKinds(db, at(5), '99.0.0');
    await claimKinds(db, at(1));
    await newer();
    expect([await relayKinds(db, silentLogger), await relayShipped(db, log), await first()]).toEqual([0, 0, 'From the next release']);
    await claimKinds(db, at(9));
    expect(await relayKinds(db, silentLogger)).toBeGreaterThan(0);
    expect(await first()).toBe('Open');
  });

  test('a change that drops a state an item of a dependent kind is in is refused, naming the kind and the item', async () => {
    const s = await seeded();
    const p = s.ada.principal;
    expect((await s.save(s.ada, s.adaWs, REQUESTS)).status).toBe(201);
    expect((await s.save(s.ada, s.adaWs, `title: Big requests\nkind: { prefix: BR, name: Big requests, base: REQ }\nviews: []\n`)).status).toBe(201);
    expect((await s.def('BR')).drawnIn).toEqual({ view: 'lifecycle', kind: 'REQ' });
    await put(s.t.ctx, p, { kind: 'BR', title: 'A new till' }, 'p1');
    await move(s.t.ctx, p, 'ADA-1', { to: 'sent' }, 'm1');
    const slug = (await s.t.ctx.db.query<{ slug: string }>("select d.slug from documents d join item_kinds k on k.document_id = d.id where k.id = (select kind_id from key_codes where code = 'REQ')"))[0]!.slug;
    const r = await s.save(s.ada, s.adaWs, REQUESTS.replace(/ {4}(states|moves): \[.*\n/g, ''), slug);
    expect(r.status).toBe(400);
    expect(r.message).toContain('kind ada/big-requests has 1 item(s) in state sent (ADA-1)');
    expect((await s.def('REQ')).states.map((x) => x.id)).toContain('sent');
  });

  test('a change that drops a label a dependent kind relies on is refused, and so is dropping the base', async () => {
    const s = await seeded();
    const needs = `title: Costed requests\nkind: { prefix: CR, name: Costed requests, base: REQ, changes: { moves: [{ from: open, to: done, needs: [label:cost] }] } }\n`;
    expect((await s.save(s.ada, s.adaWs, REQUESTS)).status).toBe(201);
    expect((await s.save(s.ada, s.adaWs, needs)).status).toBe(201);
    const slug = (await s.t.ctx.db.query<{ slug: string }>("select d.slug from documents d join item_kinds k on k.document_id = d.id where k.id = (select kind_id from key_codes where code = 'REQ')"))[0]!.slug;
    const r = await s.save(s.ada, s.adaWs, REQUESTS.replace('  labels: [{ name: cost, type: number }]\n', ''), slug);
    expect(r.status).toBe(400);
    expect(r.message).toContain('kind ada/costed-requests: the move from open to done needs label cost, which kind Costed requests does not have');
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
