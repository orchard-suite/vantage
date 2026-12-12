/** The Goals place (VAN-5054): the switch a reader's own chain of scopes makes, the cut it reads with the line above it, a goal's word for its shape, and the same place as text at `goals`. */
import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { replaceScopes, type Scope } from '../scopes/repo.ts';
import { outline } from '../text/outline.ts';
import { parseAddress } from '../text/address.ts';
import { read as readText } from '../text/read.ts';
import { goalsPlaceModel, placeHref } from '../web/goals-place-model.ts';
import { dayOf } from '../day.ts';
import { measure } from './measure.ts';
import { cutNamed, cutsFor, cutsOf, placeGoals, shapeOf } from './goals-place.ts';
import { link, put } from './write.ts';

const scope = (id: string, name: string, kind: string, more: Partial<Scope> = {}): Scope => ({ id, name, kind, facets: [], profile: {}, topics: {}, ...more });

/** A shop, its payments department, and two teams under it. */
const TREE: readonly Scope[] = [
  scope('shop', 'Shop', 'organization'),
  scope('payments', 'Payments', 'department', { parent: 'shop', steward: 'ada@example.com' }),
  scope('checkout', 'Checkout Team', 'team', { parent: 'payments', groups: ['Checkout People'] }),
  scope('ledger', 'Ledger Team', 'team', { parent: 'payments' }),
];

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

describe('the switch of the Goals place', () => {
  test('a tree of three levels lists Mine, then each scope on the reader chain by its own name, nearest first, up to everyone', () => {
    const { cuts, opens } = cutsOf(TREE, ['checkout'], []);
    expect(cuts.map((c) => [c.id, c.name, c.kind, c.scope, c.level])).toEqual([
      ['mine', 'Mine', 'mine', undefined, undefined],
      ['checkout', 'Checkout Team', 'scope', 'checkout', 'team'],
      ['payments', 'Payments', 'scope', 'payments', 'department'],
      // The one root the chain reaches is everyone, said by its own name.
      ['everyone', 'Shop', 'everyone', undefined, 'organization'],
    ]);
    expect(opens).toBe('mine');
    // A scope beside the reader's own is no cut of theirs.
    expect(cuts.some((c) => c.id === 'ledger')).toBe(false);
  });

  test('a tree with no scopes gives a person Mine and Everyone', () => {
    expect(cutsOf([], [], [])).toEqual({ cuts: [{ id: 'mine', name: 'Mine', kind: 'mine' }, { id: 'everyone', name: 'Everyone', kind: 'everyone' }], opens: 'mine' });
    // A reader the tree does not place gets the same two.
    expect(cutsOf(TREE, [], []).cuts.map((c) => c.name)).toEqual(['Mine', 'Everyone']);
    expect(cutsOf(TREE, ['gone'], []).cuts.map((c) => c.name)).toEqual(['Mine', 'Everyone']);
  });

  test('a steward opens on their scope, the highest one they answer for; a tree with two roots names no one of them everyone', () => {
    expect(cutsOf(TREE, ['checkout'], ['payments']).opens).toBe('payments');
    expect(cutsOf(TREE, [], ['checkout', 'payments']).opens).toBe('payments');
    expect(cutsOf(TREE, [], ['shop']).opens).toBe('everyone');
    const two = cutsOf([...TREE, scope('studio', 'Studio', 'organization')], ['checkout'], []);
    expect(two.cuts.map((c) => c.name)).toEqual(['Mine', 'Checkout Team', 'Payments', 'Shop', 'Everyone']);
    expect(two.cuts.map((c) => c.kind)).toEqual(['mine', 'scope', 'scope', 'scope', 'everyone']);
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
 * writes its space alone, so the goals above it are closed to him.
 */
async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob', { groups: ['Checkout People'] });
  const a = ada.principal;
  const kinds = [
    ['Shop', 'SHOP', ''],
    ['Payments', 'PAY', ''],
    ['Checkout Team', 'TEAM', ', goals: { words: { parent: Outcome, leaf: Measure } }'],
  ] as const;
  const spaces: string[] = [];
  for (const [name, prefix, goals] of kinds) {
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name }) })).body as { slug: string };
    const yaml = `title: ${name} goals\nkind: { prefix: ${prefix}, name: ${name} goals, base: goal${goals} }\nviews: []\n`;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    spaces.push(ws.slug);
  }
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', $1, id, 'user', $3, 'author' from workspaces where slug = $2", [a.orgId, spaces[2], bob.principal.userId]);
  await replaceScopes(t.ctx.db, a.orgId, 'hub', TREE);
  const period = { start: '2026-01-01', end: '2026-12-31' };
  await put(t.ctx, a, { kind: 'SHOP', title: 'Grow the business', owner: 'ada@example.com', scope: 'shop', labels: period }, 's1');
  await put(t.ctx, a, { kind: 'PAY', title: 'Cut cloud spend', owner: 'ada@example.com', scope: 'payments', labels: period }, 'p1');
  await put(t.ctx, a, { kind: 'TEAM', title: 'Lead the migration', owner: 'bob@example.com', scope: 'checkout', labels: { ...period, baseline: 0, target: 10, weight: 60 } }, 't1');
  await put(t.ctx, a, { kind: 'TEAM', title: 'Deploy daily', owner: 'ada@example.com', scope: 'checkout', labels: period }, 't2');
  await put(t.ctx, a, { kind: 'TEAM', title: 'Tidy the runbooks', owner: 'bob@example.com', scope: 'checkout', labels: { ...period, weight: 40 } }, 't3');
  await put(t.ctx, a, { kind: 'TEAM', title: 'Ship from one pipeline', owner: 'ada@example.com', scope: 'checkout', labels: { ...period, baseline: 0, target: 4 } }, 't4');
  await put(t.ctx, a, { kind: 'TEAM', title: 'Last year, kept', owner: 'bob@example.com', scope: 'checkout', labels: { year: 2025 } }, 't5');
  await link(t.ctx, a, 'PAY-1', { rel: 'part-of', target: 'SHOP-1', share: 100 }, 'l1');
  await link(t.ctx, a, 'TEAM-1', { rel: 'part-of', target: 'PAY-1', share: 30 }, 'l2');
  await link(t.ctx, a, 'TEAM-2', { rel: 'part-of', target: 'PAY-1', share: 70 }, 'l3');
  await link(t.ctx, a, 'TEAM-4', { rel: 'part-of', target: 'TEAM-2' }, 'l4');
  await measure(t.ctx, a, 'TEAM-1', { value: 5, note: 'Half the services moved.' }, 'm1');
  return { t, ada, bob };
}

describe('the Goals place', () => {
  test('the switch is the reader chain in the scope tree; a steward opens on their scope', async () => {
    const { t, ada, bob } = await seeded();
    const mine = await cutsFor(t.ctx, bob.principal);
    expect([mine.cuts.map((c) => c.id), mine.opens]).toEqual([['mine', 'checkout', 'payments', 'everyone'], 'mine']);
    const hers = await cutsFor(t.ctx, ada.principal);
    expect([hers.cuts.map((c) => c.name), hers.opens]).toEqual([['Mine', 'Payments', 'Shop'], 'payments']);
    expect(() => cutNamed(mine, 'ledger')).toThrow('ledger is not a cut of your goals; yours are mine, checkout, payments, everyone');
  });

  test('a cut reads its goals for a year, and the line above them as any reader of a goal sees it', async () => {
    const { t, bob } = await seeded();
    const cs = await cutsFor(t.ctx, bob.principal);
    const team = await placeGoals(t.ctx, bob.principal, cutNamed(cs, 'checkout'), 2026);
    expect(team.goals.map((g) => [g.row.key, g.parent]).sort()).toEqual([['TEAM-1', 'PAY-1'], ['TEAM-2', 'PAY-1'], ['TEAM-3', undefined], ['TEAM-4', 'TEAM-2']]);
    expect(team.total).toBe(4);
    // The goals above the cut are closed to Bob: he sees the little a line of sight shows, and their kind's address.
    expect(team.above.map((x) => [x.goal.key, x.goal.title, x.goal.closed, x.parent, x.kind]).sort()).toEqual([
      ['PAY-1', 'Cut cloud spend', true, 'SHOP-1', 'payments/payments-goals'],
      ['SHOP-1', 'Grow the business', true, undefined, 'shop/shop-goals'],
    ]);
    const mine = await placeGoals(t.ctx, bob.principal, cutNamed(cs, 'mine'), 2026);
    expect(mine.goals.map((g) => g.row.key).sort()).toEqual(['TEAM-1', 'TEAM-3']);
    expect(mine.above.map((x) => x.goal.key).sort()).toEqual(['PAY-1', 'SHOP-1']);
    // Another year is another cut; a filter narrows it, and one that does not read leaves the cut whole and says why.
    expect((await placeGoals(t.ctx, bob.principal, cutNamed(cs, 'mine'), 2025)).goals.map((g) => g.row.key)).toEqual(['TEAM-5']);
    expect((await placeGoals(t.ctx, bob.principal, cutNamed(cs, 'checkout'), 2026, 'owner: ada@example.com')).goals.map((g) => g.row.key).sort()).toEqual(['TEAM-2', 'TEAM-4']);
    const bad = await placeGoals(t.ctx, bob.principal, cutNamed(cs, 'checkout'), 2026, 'colour: red');
    expect([bad.goals.length, typeof bad.error]).toEqual([4, 'string']);
    expect((await refusal(placeGoals(t.ctx, bob.principal, cutNamed(cs, 'mine'), 26))).message).toContain('a year is four digits');
  });

  test('the table nests goals under the line above them, sets a goal that is part of nothing apart, and words each by its shape', async () => {
    const { t, bob } = await seeded();
    const m = await goalsPlaceModel(t.ctx, bob.principal, { cut: 'checkout', year: 2026 });
    const rows = m.list.source.rows;
    expect(rows.map((r) => [r.key, r.parent, r.groups['line'], r.closed === true, r.quiet === true])).toEqual([
      ['PAY-1', 'SHOP-1', '', true, true],
      ['SHOP-1', undefined, '', true, true],
      ['TEAM-1', 'PAY-1', '', false, false],
      ['TEAM-3', undefined, 'apart', false, false],
      ['TEAM-2', 'PAY-1', '', false, false],
      ['TEAM-4', 'TEAM-2', '', false, false],
    ]);
    const word = (key: string): string | undefined => {
      const c = rows.find((r) => r.key === key)?.cells['shape'];
      return c?.kind === 'text' ? c.text : undefined;
    };
    // Objective and Key result where a kind names no words; the team's kind names its own.
    expect([word('SHOP-1'), word('PAY-1'), word('TEAM-2'), word('TEAM-1'), word('TEAM-4'), word('TEAM-3')]).toEqual(['Objective', 'Objective', 'Outcome', 'Measure', 'Measure', 'Goal']);
    expect(m.list.source.tree).toEqual({ group: 'line', fit: true });
    expect(m.list.source.groupings[0]!.groups.map((g) => [g.id, g.text, g.count])).toEqual([['', 'Lines of goals', undefined], ['apart', 'Part of nothing', 1]]);
    expect(m.words).toBe('4 goals for 2026, in Checkout Team');
    // A link names what the place would not choose itself: a cut that is not the one it opens on, a year that is not this one.
    const year = dayOf().startsWith('2026') ? undefined : 2026;
    expect(m.cuts.map((c) => [c.text, c.on, c.href])).toEqual([
      ['Mine', false, placeHref({ year })],
      ['Checkout Team', true, placeHref({ cut: 'checkout', year })],
      ['Payments', false, placeHref({ cut: 'payments', year })],
      ['Shop', false, placeHref({ cut: 'everyone', year })],
    ]);
    expect(placeHref({ cut: 'checkout', year: 2027, view: 'table', query: 'owner: me' })).toBe('/goals?cut=checkout&year=2027&view=table&query=owner%3A+me');
    expect(rows.find((r) => r.key === 'TEAM-1')!.cells['progress']).toMatchObject({ kind: 'progress', parts: { attributed: 0.5, attested: 0 }, label: 'TEAM-1' });

    // The flat table is the cut alone, with the columns a person picks and a filter that saves as a view.
    const flat = await goalsPlaceModel(t.ctx, bob.principal, { cut: 'checkout', year: 2026, view: 'table', query: 'owner: bob@example.com' });
    expect(flat.list.source.rows.map((r) => r.key)).toEqual(['TEAM-1', 'TEAM-3']);
    expect(flat.list.display.view).toBe('table');
    expect(flat.views.save).toEqual({ query: 'base: goal owner: bob@example.com' });
    expect(flat.list.source.options.props.map((p) => p.id)).toContain('measure');
    expect(flat.words).toBe('2 goals match the filter for 2026, in Checkout Team');
  });

  test('the page opens at /goals on the reader own cut, and refuses a cut that is not theirs', async () => {
    const { t, ada, bob } = await seeded();
    const page = await pageModel(t, '/goals?year=2026', bob.headers, 'goals-place');
    expect([page.title, page.view.cuts.find((c) => c.on)?.text, page.view.list.source.rows.filter((r) => !r.closed).map((r) => r.key)]).toEqual(['Goals', 'Mine', ['TEAM-1', 'TEAM-3']]);
    // Ada answers for payments, so the place opens there for her.
    expect((await pageModel(t, '/goals?year=2026', ada.headers, 'goals-place')).view.cuts.find((c) => c.on)?.text).toBe('Payments');
    expect((await t.app.request('/goals?cut=ledger', { headers: bob.headers })).status).toBe(400);
    expect((await t.app.request('/goals?year=26', { headers: bob.headers })).status).toBe(400);
  });

  test('an agent reads the same place as text at goals, cut by the same scopes', async () => {
    const { t, bob } = await seeded();
    const text = (await readText(t.ctx, bob.principal, ['goals/checkout#2026'])).text;
    expect(text.split('\n').slice(0, 3)).toEqual([
      '=== goals/checkout#2026 ===',
      'goals for 2026, in Checkout Team and the scopes under it (goals/checkout): 4',
      'cuts: goals/mine Mine; goals/checkout Checkout Team, the team; goals/payments Payments, the department; goals/everyone Shop, the organization',
    ]);
    expect(text).toContain('  SHOP-1  Objective  draft  Grow the business  (above this cut; you may not open it)  owner ada@example.com  in shop');
    expect(text).toContain('    PAY-1  Objective  draft  Cut cloud spend  (above this cut; you may not open it)');
    expect(text).toContain('      TEAM-1  Measure  draft  Lead the migration  owner bob@example.com  in checkout-team');
    expect(text).toContain('      TEAM-2  Outcome  draft  Deploy daily');
    expect(text).toContain('        TEAM-4  Measure  draft  Ship from one pipeline');
    expect(text).toContain('part of nothing (1): no goal above them and none under them\n  TEAM-3  Goal  draft  Tidy the runbooks');
    expect(text).toContain('read one: vantage_read <key>; its line of sight <key>#line. Another year: goals/checkout#2027');
    // The line opens no goal above the cut.
    expect(text).not.toContain('Half the services moved.');

    // `goals` is the cut the place opens on, and its outline is the same lines.
    const year = Number(dayOf().slice(0, 4));
    expect((await outline(t.ctx, bob.principal, parseAddress('goals'))).split('\n')[0]).toBe(`goals for ${year}, yours (goals/mine): ${year === 2026 ? 2 : 0}`);
    expect(text).toContain(await outline(t.ctx, bob.principal, parseAddress('goals/checkout#2026')));
    // A read of many answers each address; one it refuses says why in its place.
    const refused = (await readText(t.ctx, bob.principal, ['goals/ledger', 'goals#q3'])).text;
    expect(refused).toContain('ledger is not a cut of your goals');
    expect(refused).toContain('goals has one part, a year');
  });
});
