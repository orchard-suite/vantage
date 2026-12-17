/** The Goals place (VAN-5054): the switch a reader's own chain of scopes makes, the cut it reads with the line above it, a goal's word for its shape, its picture, and the same place as text at `goals`. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { replaceScopes, type Scope } from '../scopes/repo.ts';
import { read as readText } from '../text/read.ts';
import { goalsPlaceModel } from '../web/goals-place-model.ts';
import { measure } from './measure.ts';
import { cutNamed, cutsFor, cutsHolding, cutsOf, narrowed, placeGoals, shapeOf } from './goals-place.ts';
import { goalTree, pictureReach } from './goals-tree.ts';
import { link, put } from './write.ts';

const scope = (id: string, name: string, kind: string, more: Partial<Scope> = {}): Scope => ({ id, name, kind, facets: [], profile: {}, topics: {}, ...more });

/** A shop, its payments department, and two teams under it. */
const TREE: readonly Scope[] = [
  scope('shop', 'Shop', 'organization', { steward: 'dee@example.com' }),
  scope('payments', 'Payments', 'department', { parent: 'shop', steward: 'ada@example.com' }),
  scope('checkout', 'Checkout Team', 'team', { parent: 'payments', groups: ['Checkout People'] }),
  scope('ledger', 'Ledger Team', 'team', { parent: 'payments' }),
];

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

describe('the switch of the Goals place', () => {
  test('the switch lists everyone, then each scope on the reader chain from the top down, then Mine; a steward opens on the highest scope they answer for', () => {
    const { cuts, opens } = cutsOf(TREE, ['checkout'], []);
    expect(cuts.map((c) => [c.id, c.kind, c.scope])).toEqual([
      ['everyone', 'everyone', undefined],
      ['payments', 'scope', 'payments'],
      ['checkout', 'scope', 'checkout'],
      ['mine', 'mine', undefined],
    ]);
    expect(opens).toBe('mine');
    // A scope beside the reader's own is no cut of theirs.
    expect(cuts.some((c) => c.id === 'ledger')).toBe(false);
    // A reader the tree does not place gets Mine and Everyone.
    expect(cutsOf(TREE, ['gone'], []).cuts.map((c) => c.id)).toEqual(['everyone', 'mine']);
    expect(cutsOf(TREE, ['checkout'], ['payments']).opens).toBe('payments');
    expect(cutsOf(TREE, [], ['checkout', 'payments']).opens).toBe('payments');
    expect(cutsOf(TREE, [], ['shop']).opens).toBe('everyone');
    // A tree with two roots names no one of them everyone.
    const two = cutsOf([...TREE, scope('studio', 'Studio', 'organization')], ['checkout'], []);
    expect(two.cuts.map((c) => c.kind)).toEqual(['everyone', 'scope', 'scope', 'scope', 'mine']);
  });

  test('the switch offers no cut that would open on an empty page, and opens on one that holds goals', () => {
    const cs = cutsOf(TREE, ['checkout'], []);
    // Payments holds a goal of its own and the checkout team none: the team and Mine leave the switch.
    const held = cutsHolding(TREE, cs.cuts, new Set(['payments']), false, true);
    expect(narrowed(cs, held)).toEqual({ cuts: cs.cuts.filter((c) => ['everyone', 'payments'].includes(c.id)), opens: 'payments' });
    // A goal in a team counts for every scope above it.
    expect([...cutsHolding(TREE, cs.cuts, new Set(['checkout']), true, true)].sort()).toEqual(['checkout', 'everyone', 'mine', 'payments']);
    // A cut an address names stays, so another year of it still opens; with nothing held, everyone is left to say why.
    expect(narrowed(cs, new Set(), 'checkout').cuts.map((c) => c.id)).toEqual(['checkout']);
    expect(narrowed(cs, new Set())).toEqual({ cuts: [cs.cuts[0]!], opens: 'everyone' });
  });

  test('a goal reads by its shape: one with child goals, one with a measure and none, or neither', () => {
    const none = { readings: 0 } as Parameters<typeof shapeOf>[0]['measure'];
    const kids = (total: number) => ({ total }) as Parameters<typeof shapeOf>[0]['children'];
    expect(shapeOf({ children: kids(2), measure: { ...none, target: 10 } })).toBe('parent');
    expect(shapeOf({ children: kids(0), measure: { ...none, target: 10 } })).toBe('leaf');
    expect(shapeOf({ children: kids(0), measure: { ...none, readings: 1 } })).toBe('leaf');
    expect(shapeOf({ children: kids(0), measure: none })).toBe('plain');
  });
});

/**
 * The shop's goal, the payments goal under it, and the checkout team's
 * goals under that, one of them part of nothing. Ada keeps every space and
 * answers for payments. Bob signs in with the checkout team's group and
 * writes its space alone, so the goals above it are closed to him. Cy reads
 * the checkout team's space and owns no goal. Dee answers for the shop and
 * holds no grant; the ledger team keeps a goal in a restricted space.
 */
const goals = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob', { groups: ['Checkout People'] });
  const cy = await t.bearer('cy', { groups: ['Checkout People'] });
  const dee = await t.bearer('dee');
  const a = ada.principal;
  const kinds = [
    ['Shop', 'SHOP', ''],
    ['Payments', 'PAY', ''],
    ['Checkout Team', 'TEAM', ', goals: { words: { parent: Outcome, leaf: Measure } }'],
    ['Ledger Team', 'LED', ''],
  ] as const;
  const spaces: string[] = [];
  for (const [name, prefix, goals] of kinds) {
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name }) })).body as { slug: string };
    const yaml = `title: ${name} goals\nkind: { prefix: ${prefix}, name: ${name} goals, base: goal${goals} }\nviews: []\n`;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    spaces.push(ws.slug);
  }
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', $1, id, 'user', $3, 'author' from workspaces where slug = $2", [a.orgId, spaces[2], bob.principal.userId]);
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g2', $1, id, 'user', $3, 'viewer' from workspaces where slug = $2", [a.orgId, spaces[2], cy.principal.userId]);
  await t.ctx.db.query("update workspaces set level = 'restricted' where slug = $1", [spaces[3]]);
  await replaceScopes(t.ctx.db, a.orgId, 'hub', TREE);
  const period = { start: '2026-01-01', end: '2026-12-31' };
  await put(t.ctx, a, { kind: 'SHOP', title: 'Grow the business', owner: 'ada@example.com', scope: 'shop', labels: period }, 's1');
  await put(t.ctx, a, { kind: 'PAY', title: 'Cut cloud spend', owner: 'ada@example.com', scope: 'payments', labels: period }, 'p1');
  await put(t.ctx, a, { kind: 'TEAM', title: 'Lead the migration', owner: 'bob@example.com', scope: 'checkout', labels: { ...period, baseline: 0, target: 10, weight: 60 } }, 't1');
  await put(t.ctx, a, { kind: 'TEAM', title: 'Deploy daily', owner: 'ada@example.com', scope: 'checkout', labels: period }, 't2');
  await put(t.ctx, a, { kind: 'TEAM', title: 'Tidy the runbooks', owner: 'bob@example.com', scope: 'checkout', labels: { ...period, weight: 40 } }, 't3');
  await put(t.ctx, a, { kind: 'TEAM', title: 'Ship from one pipeline', owner: 'ada@example.com', scope: 'checkout', labels: { ...period, baseline: 0, target: 4 } }, 't4');
  await put(t.ctx, a, { kind: 'LED', title: 'Close the books in a day', owner: 'ada@example.com', scope: 'ledger', labels: period }, 'v1');
  await put(t.ctx, a, { kind: 'TEAM', title: 'Last year, kept', owner: 'bob@example.com', scope: 'checkout', labels: { year: 2025 } }, 't5');
  await link(t.ctx, a, 'PAY-1', { rel: 'part-of', target: 'SHOP-1', share: 100 }, 'l1');
  await link(t.ctx, a, 'TEAM-1', { rel: 'part-of', target: 'PAY-1', share: 30 }, 'l2');
  await link(t.ctx, a, 'TEAM-2', { rel: 'part-of', target: 'PAY-1', share: 70 }, 'l3');
  await link(t.ctx, a, 'TEAM-4', { rel: 'part-of', target: 'TEAM-2' }, 'l4');
  await measure(t.ctx, a, 'TEAM-1', { value: 5, note: 'Half the services moved.' }, 'm1');
  return { ada, bob, cy, dee };
});

async function seeded() {
  const t = await goals();
  return { t, ...t.made };
}

describe('the Goals place', () => {
  test('a cut reads its goals for a year, the line above them closed to a reader who may not open them, and refuses a cut that is not theirs', async () => {
    const { t, ada, bob, cy, dee } = await seeded();
    const cs = await cutsFor(t.ctx, bob.principal, 2026);
    expect([cs.cuts.map((c) => c.id), cs.opens]).toEqual([['everyone', 'payments', 'checkout', 'mine'], 'mine']);
    expect((await cutsFor(t.ctx, ada.principal, 2026)).opens).toBe('payments');
    // A reader who owns no goal opens on the nearest goals up their line, never on an empty page (VAN-5066).
    expect([(await cutsFor(t.ctx, cy.principal, 2026)).opens, (await cutsFor(t.ctx, cy.principal, 2024)).opens]).toEqual(['checkout', 'everyone']);
    // A year with no goal leaves only everyone, to say so.
    expect((await cutsFor(t.ctx, bob.principal, 2024)).cuts.map((c) => c.id)).toEqual(['everyone']);
    // The shop's steward holds no grant and reads every goal under the shop, short of a restricted space (VAN-5066).
    const top = await cutsFor(t.ctx, dee.principal, 2026);
    expect(top.opens).toBe('everyone');
    expect((await placeGoals(t.ctx, dee.principal, cutNamed(top, 'everyone'), 2026)).goals.map((g) => g.row.key).sort()).toEqual(['PAY-1', 'SHOP-1', 'TEAM-1', 'TEAM-2', 'TEAM-3', 'TEAM-4']);
    expect(() => cutNamed(cs, 'ledger')).toThrow('ledger is not a cut of your goals');
    const team = await placeGoals(t.ctx, bob.principal, cutNamed(cs, 'checkout'), 2026);
    expect(team.goals.map((g) => [g.row.key, g.parent]).sort()).toEqual([['TEAM-1', 'PAY-1'], ['TEAM-2', 'PAY-1'], ['TEAM-3', undefined], ['TEAM-4', 'TEAM-2']]);
    expect(team.above.map((x) => [x.goal.key, x.goal.closed, x.parent]).sort()).toEqual([
      ['PAY-1', true, 'SHOP-1'],
      ['SHOP-1', true, undefined],
    ]);
    const mine = await placeGoals(t.ctx, bob.principal, cutNamed(cs, 'mine'), 2026);
    expect(mine.goals.map((g) => g.row.key).sort()).toEqual(['TEAM-1', 'TEAM-3']);
    // Another year is another cut; a filter narrows it, and one that does not read leaves the cut whole and says why.
    expect((await placeGoals(t.ctx, bob.principal, cutNamed(cs, 'mine'), 2025)).goals.map((g) => g.row.key)).toEqual(['TEAM-5']);
    expect((await placeGoals(t.ctx, bob.principal, cutNamed(cs, 'checkout'), 2026, 'owner: ada@example.com')).goals.map((g) => g.row.key).sort()).toEqual(['TEAM-2', 'TEAM-4']);
    const bad = await placeGoals(t.ctx, bob.principal, cutNamed(cs, 'checkout'), 2026, 'colour: red');
    expect([bad.goals.length, typeof bad.error]).toEqual([4, 'string']);
    expect((await refusal(placeGoals(t.ctx, bob.principal, cutNamed(cs, 'mine'), 26))).message).toContain('a year is four digits');
    expect((await t.app.request('/goals?cut=ledger', { headers: bob.headers })).status).toBe(400);
    // A space's Goals line opens the place cut to the space: the goals kept there, and a space the reader may not open is refused.
    const slugOf = async (name: string): Promise<string> => (await t.ctx.db.query<{ slug: string }>('select slug from workspaces where name = $1', [name]))[0]!.slug;
    const kept = `space:${await slugOf('Checkout Team')}`;
    expect((await placeGoals(t.ctx, cy.principal, cutNamed(await cutsFor(t.ctx, cy.principal, 2026, kept), kept), 2026)).goals.map((g) => g.row.key).sort()).toEqual(['TEAM-1', 'TEAM-2', 'TEAM-3', 'TEAM-4']);
    expect((await refusal(cutsFor(t.ctx, bob.principal, 2026, `space:${await slugOf('Ledger Team')}`))).status).toBeGreaterThanOrEqual(400);
  });

  test('the table nests goals under the line above them and sets a goal that is part of nothing apart', async () => {
    const { t, bob } = await seeded();
    const m = await goalsPlaceModel(t.ctx, bob.principal, { cut: 'checkout', year: 2026, view: 'tree' });
    expect(m.list.source.rows.map((r) => [r.key, r.parent, r.groups['line'], r.closed === true])).toEqual([
      ['PAY-1', 'SHOP-1', '', true],
      ['SHOP-1', undefined, '', true],
      ['TEAM-1', 'PAY-1', '', false],
      ['TEAM-3', undefined, 'apart', false],
      ['TEAM-2', 'PAY-1', '', false],
      ['TEAM-4', 'TEAM-2', '', false],
    ]);
  });

  test('the picture and the text read the line above with its shares, open no goal closed to the reader, and the picture needs a sign-in', async () => {
    const { t, bob } = await seeded();
    const cs = await cutsFor(t.ctx, bob.principal, 2026);
    const mine = cutNamed(cs, 'mine');
    expect(pictureReach(mine)).toEqual({ every: true, beside: true });
    expect(pictureReach(cutNamed(cs, 'checkout'))).toEqual({ every: true, beside: false });
    const read = await placeGoals(t.ctx, bob.principal, mine, 2026, undefined, pictureReach(mine));
    // Deploy daily is another person's goal under the same goal as Bob's own.
    expect(read.beside.map((x) => [x.goal.key, x.parents])).toEqual([['TEAM-2', [{ key: 'PAY-1', share: 70 }]]]);
    expect(goalTree(read).goals.map((g) => [g.key, g.quiet === true, g.url, g.parents])).toEqual([
      ['PAY-1', true, undefined, [{ key: 'SHOP-1', share: 1 }]],
      ['SHOP-1', true, undefined, []],
      ['TEAM-1', false, '/w/checkout-team/work/TEAM-1', [{ key: 'PAY-1', share: 0.3 }]],
      ['TEAM-3', false, '/w/checkout-team/work/TEAM-3', []],
      ['TEAM-2', true, '/w/checkout-team/work/TEAM-2', [{ key: 'PAY-1', share: 0.7 }]],
    ]);
    const at = '/api/v1/goals/picture?cut=checkout&year=2026';
    const drawn = await (await t.app.request(at, { headers: bob.headers })).text();
    expect([drawn.includes('href="/w/checkout-team/work/TEAM-1"'), drawn.includes('work/SHOP-1')]).toEqual([true, false]);
    expect((await t.app.request(at)).status).toBe(401);
    const text = (await readText(t.ctx, bob.principal, ['goals/checkout#2026'])).text;
    expect(text).toContain('SHOP-1  Objective  draft  Grow the business  (above this cut; you may not open it)');
    expect(text).not.toContain('Half the services moved.');
    expect((await readText(t.ctx, bob.principal, ['goals/ledger'])).text).toContain('ledger is not a cut of your goals');
  });
});
