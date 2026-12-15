/**
 * The goal model of VAN-3108: share alone rolls a goal up, and the upgrade
 * keeps every total; weight is the owner's review weight, summed across
 * workspaces; a manager reads their report's personal goals and nothing
 * else there, read only; a parent's readers see a child's title and
 * progress; a person's goals page lists their goals in every workspace;
 * and a goal kind's `goals:` block tailors categories, contributors, and
 * reviews.
 */
import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import { HttpError } from '../http.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { outline } from '../text/outline.ts';
import { read as readText } from '../text/read.ts';
import { parseAddress } from '../text/address.ts';
import { writeDay } from '../journal/store.ts';
import { get } from './read.ts';
import { link, move, note, put, watch } from './write.ts';
import { measure } from './measure.ts';
import { attest } from './attest.ts';
import { goalsView } from './goals-view.ts';
import { backfillShares } from './goal-shares.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

type T = Awaited<ReturnType<typeof testApp>>;

async function kind(t: T, headers: Record<string, string>, slug: string, yaml: string): Promise<void> {
  expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
}

/** Ada keeps department goals in a team workspace and her own in her personal one; Bob is her manager; Cy is neither. */
async function world() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const cy = await t.bearer('cy');
  const mine = (await workspaceAt(t.ctx, ada.principal, '~', 'author')).slug;
  const team = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Checkout Team' }) })).body as { slug: string }).slug;
  await kind(t, ada.headers, team, 'title: Department goals\nkind: { prefix: DEPT, name: Department goals, base: goal, goals: { categories: [Growth, Delivery], reviews: { mid: 7 } } }\nviews: []\n');
  await kind(t, ada.headers, mine, 'title: My goals\nkind: { prefix: PER, name: My goals, base: goal }\nviews: []\n');
  await kind(t, ada.headers, mine, 'title: My plans\nkind: { prefix: NOTE, name: My plans, base: work-item }\nviews: []\n');
  await t.ctx.db.query('insert into person_managers (org_id, user_id, manager_id) values ($1, $2, $3)', [ada.principal.orgId, ada.principal.userId, bob.principal.userId]);
  // Bob reaches him again, now a manager, so the hub sees the relation.
  return { t, ada, bob: { ...bob, principal: (await t.bearer('bob')).principal }, cy, mine, team };
}

/** Whether a person may read an item at all. */
const reads = async (t: T, p: Awaited<ReturnType<T['bearer']>>['principal'], key: string): Promise<boolean> => {
  const [c] = await get(t.ctx, p, [key]);
  return !!c && 'card' in c;
};

const card = async (t: T, p: Awaited<ReturnType<T['bearer']>>['principal'], key: string) => {
  const [c] = await get(t.ctx, p, [key]);
  if (!c || !('card' in c)) throw new Error(`no card for ${key}`);
  return c.card;
};

describe('share alone rolls a goal up (VAN-3108)', () => {
  test('the upgrade copies a weight onto a link with no share, and no rollup total moves', async () => {
    const t = await testApp();
    const ada = await t.bearer('ada');
    const a = ada.principal;
    const team = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Checkout Team' }) })).body as { slug: string }).slug;
    await kind(t, ada.headers, team, 'title: Goals\nkind: { prefix: GOAL, name: Goals, base: goal }\nviews: []\n');
    // Nobody owns a parent here, so each is its children alone.
    // GOAL-1 rolled up its children by weight; GOAL-4 by equal parts; GOAL-7 by one share and one weight.
    await put(t.ctx, a, { kind: 'GOAL', title: 'Ship faster', owner: null, labels: { year: 2027 } }, 'g1');
    await put(t.ctx, a, { kind: 'GOAL', title: 'Deploy daily', parent: 'GOAL-1', labels: { year: 2027, weight: 60, baseline: 0, target: 10 } }, 'g2');
    await put(t.ctx, a, { kind: 'GOAL', title: 'Halve lead time', parent: 'GOAL-1', labels: { year: 2027, weight: 30, baseline: 0, target: 4 } }, 'g3');
    await put(t.ctx, a, { kind: 'GOAL', title: 'Spend less', owner: null, labels: { year: 2027 } }, 'g4');
    await put(t.ctx, a, { kind: 'GOAL', title: 'Idle disks', parent: 'GOAL-4', labels: { year: 2027, baseline: 0, target: 10 } }, 'g5');
    await put(t.ctx, a, { kind: 'GOAL', title: 'Reserved', parent: 'GOAL-4', labels: { year: 2027, baseline: 0, target: 10 } }, 'g6');
    await put(t.ctx, a, { kind: 'GOAL', title: 'Grow people', owner: null, labels: { year: 2027 } }, 'g7');
    await put(t.ctx, a, { kind: 'GOAL', title: 'Mentor two', parent: 'GOAL-7', labels: { year: 2027, weight: 40, baseline: 0, target: 2 } }, 'g8');
    await put(t.ctx, a, { kind: 'GOAL', title: 'Hire two', labels: { year: 2027, weight: 70, baseline: 0, target: 2 } }, 'g9');
    await link(t.ctx, a, 'GOAL-9', { rel: 'part-of', target: 'GOAL-7', share: 20 }, 'l1');
    for (const [key, value] of [['GOAL-2', 10], ['GOAL-3', 2], ['GOAL-5', 10], ['GOAL-6', 0], ['GOAL-8', 2], ['GOAL-9', 0]] as const) await measure(t.ctx, a, key, { value }, `m-${key}`);
    // What each parent read under the old rule, a child's weight where its link has no share.
    const before = { 'GOAL-1': (60 * 1 + 30 * 0.5) / 90, 'GOAL-4': 0.5, 'GOAL-7': (40 * 1 + 20 * 0) / 60 };
    // Until the upgrade runs, GOAL-1's children count the same.
    expect((await card(t, a, 'GOAL-1')).goal?.progress).toBeCloseTo(0.75, 6);
    expect(await backfillShares(t.ctx.db)).toBe(3);
    for (const [key, total] of Object.entries(before)) expect((await card(t, a, key)).goal?.progress).toBeCloseTo(total, 6);
    expect((await card(t, a, 'GOAL-3')).goal?.parents).toEqual([{ key: 'GOAL-1', title: 'Ship faster', workspace: team, share: 30 }]);
    expect((await card(t, a, 'GOAL-9')).goal?.parents.map((x) => x.share)).toEqual([20]);
    expect((await readText(t.ctx, a, ['GOAL-3#history'])).text).toContain('the hub: linked part of');
    expect(await backfillShares(t.ctx.db)).toBe(0);
  });
});

describe("weight is the owner's review weight (VAN-3108)", () => {
  test("one owner's goals for a year sum across every space, dropped ones left out", async () => {
    const { t, ada } = await world();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Ship faster', owner: 'me', labels: { year: 2027, weight: 60 } }, 'd1');
    await put(t.ctx, a, { kind: 'PER', title: 'Learn Go', owner: 'me', labels: { year: 2027, weight: 30 } }, 'p1');
    await put(t.ctx, a, { kind: 'PER', title: 'Old idea', owner: 'me', labels: { year: 2027, weight: 50 } }, 'p2');
    await move(t.ctx, a, 'ADA-2', { to: 'dropped', note: 'Not this year.' }, 'v1');
    const words = "its owner's review weights for 2027, across every space, sum to 90, not 100";
    expect((await card(t, a, 'DEPT-1')).goal?.weights).toBe(words);
    expect((await card(t, a, 'ADA-1')).goal?.weights).toBe(words);
    await put(t.ctx, a, { kind: 'PER', title: 'Speak once', owner: 'me', labels: { year: 2027, weight: 10 } }, 'p3');
    expect((await card(t, a, 'DEPT-1')).goal?.weights).toBeUndefined();
    // Another year is another sum.
    await put(t.ctx, a, { kind: 'PER', title: 'Next year', owner: 'me', labels: { year: 2028, weight: 40 } }, 'p4');
    expect((await card(t, a, 'ADA-4')).goal?.weights).toBe("its owner's review weights for 2028, across every space, sum to 40, not 100");
  });
});

describe("a manager reads a report's personal goals (VAN-3108)", () => {
  test('the manager reads the goals and nothing else in the personal space, and changes nothing', async () => {
    const { t, ada, bob, mine } = await world();
    const a = ada.principal;
    const b = bob.principal;
    await put(t.ctx, a, { kind: 'PER', title: 'Learn Go', owner: 'me', labels: { year: 2027, weight: 30 } }, 'p1');
    await put(t.ctx, a, { kind: 'NOTE', title: 'Ask for a raise' }, 'n1');
    await writeDay(t.ctx, a, await workspaceAt(t.ctx, a, '~', 'author'), '2027-03-02', '# Monday\n\nPrivate.\n', { revision: undefined, surface: 'mcp' });
    expect((await card(t, b, 'ADA-1')).title).toBe('Learn Go');
    expect((await readText(t.ctx, b, ['ADA-1#measure'])).text).toContain('ADA-1 measures and attestations');
    expect(await outline(t.ctx, b, parseAddress('?base: goal label: year=2027'))).toContain('ADA-1');
    expect(await reads(t, b, 'ADA-2')).toBe(false);
    expect(await outline(t.ctx, b, parseAddress('?workspace: ' + mine))).not.toContain('ADA-2');
    const day = await readText(t.ctx, b, [`${mine}/journal/2027-03-02`]).then((r) => r.text, (e: unknown) => String(e));
    expect(day).not.toContain('Private.');
    const ro = 'as its owner\'s manager';
    expect((await refusal(note(t.ctx, b, 'ADA-1', 'Nice.', 'w1'))).message).toContain(ro);
    expect((await refusal(measure(t.ctx, b, 'ADA-1', { value: 3 }, 'w2'))).message).toContain(ro);
    expect((await refusal(move(t.ctx, b, 'ADA-1', { to: 'active' }, 'w3'))).message).toContain(ro);
    expect((await refusal(put(t.ctx, b, { item: 'ADA-1', title: 'Learn Rust' }, 'w4'))).message).toContain(ro);
    expect((await refusal(watch(t.ctx, b, 'ADA-1', true, 'w5'))).message).toContain(ro);
    expect((await refusal(link(t.ctx, b, 'ADA-1', { rel: 'relates', target: 'ADA-1' }, 'w6'))).message).toContain(ro);
    expect((await refusal(attest(t.ctx, b, 'ADA-1', { points: 10, note: 'Helped.' }, 'w7'))).status).toBe(403);
    expect((await card(t, a, 'ADA-1')).title).toBe('Learn Go');
  });

  test('a person who is not the manager reads none of them', async () => {
    const { t, ada, cy, mine } = await world();
    await put(t.ctx, ada.principal, { kind: 'PER', title: 'Learn Go', owner: 'me', labels: { year: 2027 } }, 'p1');
    expect(await reads(t, cy.principal, 'ADA-1')).toBe(false);
    expect(await outline(t.ctx, cy.principal, parseAddress('?base: goal label: year=2027'))).not.toContain('ADA-1');
    expect((await refusal(goalsView(t.ctx, cy.principal, mine, 2027))).status).toBeGreaterThanOrEqual(400);
    const page = await t.json(`/w/${mine}/goals?year=2027`, { headers: cy.headers });
    expect(page.status).toBeGreaterThanOrEqual(400);
  });
});

describe("a person's goals page (VAN-3108)", () => {
  test('lists their goals in every space in two groups, with the weight total, dropped ones folded, and their manager reads it', async () => {
    const { t, ada, bob, mine, team } = await world();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'DEPT', title: 'Ship faster', owner: 'me', labels: { year: 2027, weight: 60 } }, 'd1');
    await put(t.ctx, a, { kind: 'PER', title: 'Learn Go', owner: 'me', labels: { year: 2027, weight: 30 } }, 'p1');
    await put(t.ctx, a, { kind: 'PER', title: 'Lead the migration', owner: 'me', parent: 'DEPT-1', labels: { year: 2027, weight: 20, baseline: 0, target: 10 } }, 'p2');
    await put(t.ctx, a, { kind: 'PER', title: 'Old idea', owner: 'me', labels: { year: 2027, weight: 40 } }, 'p3');
    await move(t.ctx, a, 'ADA-3', { to: 'dropped', note: 'Not this year.' }, 'v1');
    const v = await goalsView(t.ctx, a, mine, 2027);
    const me = v.person!;
    expect(me.department.map((g) => [g.key, g.workspace, g.weight])).toEqual([['DEPT-1', team, 60]]);
    expect(me.personal.map((g) => g.key)).toEqual(['ADA-1', 'ADA-2']);
    expect(me.dropped.map((g) => g.key)).toEqual(['ADA-3']);
    expect(me.weight).toBe(110);
    expect(me.weights).toBe('the review weights for 2027 sum to 110, not 100');
    expect(me.checkpoints.map((c) => [c.id, c.due?.month])).toEqual([['check-in', undefined], ['mid-year', 7], ['year-end', 12]]);
    expect(me.readOnly).toBe(false);
    const page = (await pageModel(t, `/w/${mine}/goals?year=2027`, ada.headers, 'goals')).view;
    expect(page.title).toBe('My goals for 2027');
    if (page.body.kind !== 'person') throw new Error(page.body.kind);
    expect([page.body.weight, page.body.department.map((g) => g.key), page.body.personal.map((g) => g.key)]).toEqual([110, ['DEPT-1'], ['ADA-1', 'ADA-2']]);
    expect(page.body.dropped).toEqual({ count: 1, href: `/w/${mine}/goals?year=2027&dropped=1` });
    const shown = (await pageModel(t, `/w/${mine}/goals?year=2027&dropped=1`, ada.headers, 'goals')).view.body;
    expect(shown.kind === 'person' && shown.dropped && 'rows' in shown.dropped ? shown.dropped.rows.map((g) => g.title) : []).toEqual(['Old idea']);
    expect((await readText(t.ctx, a, [`${mine}#goals:2027`])).text).toContain('Department (1):\n  DEPT-1');
    expect((await readText(t.ctx, a, ['~#goals:2027'])).text).toContain('my goals for 2027, in every space: review weights 110 of 100');
    // The manager reads the same goals, read only; the department goal sits in a workspace they may not open, so it is counted.
    const theirs = (await goalsView(t.ctx, bob.principal, mine, 2027)).person!;
    expect(theirs.readOnly).toBe(true);
    expect(theirs.personal.map((g) => g.key)).toEqual(['ADA-1', 'ADA-2']);
    expect(theirs.closed).toBe(1);
    const read = (await pageModel(t, `/w/${mine}/goals?year=2027`, bob.headers, 'goals')).view;
    expect([read.body.kind === 'person' && read.body.readOnly, read.boards]).toEqual([true, []]);
    const api = await t.json(`/api/v1/workspaces/${mine}/goals?year=2027`, { headers: bob.headers });
    expect((api.body['person'] as { personal: unknown[] }).personal.length).toBe(2);
    // On the manager's own page, their reports.
    const own = (await goalsView(t.ctx, bob.principal, (await workspaceAt(t.ctx, bob.principal, '~', 'viewer')).slug, 2027)).person!;
    expect(own.reports.map((r) => r.workspace)).toEqual([mine]);
  });

  test("a parent's readers see a child's title, share, and progress, never its notes", async () => {
    const { t, ada, cy, team } = await world();
    const a = ada.principal;
    expect((await t.json(`/api/v1/workspaces/${team}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: cy.principal.userId }) })).status).toBeLessThan(300);
    await put(t.ctx, a, { kind: 'DEPT', title: 'Ship faster', owner: 'me', labels: { year: 2027 } }, 'd1');
    await put(t.ctx, a, { kind: 'PER', title: 'Lead the migration', owner: 'me', labels: { year: 2027, baseline: 0, target: 10 } }, 'p1');
    await link(t.ctx, a, 'ADA-1', { rel: 'part-of', target: 'DEPT-1', share: 50 }, 'l1');
    await measure(t.ctx, a, 'ADA-1', { value: 4, note: 'Private detail.' }, 'm1');
    const c = await card(t, (await t.bearer('cy')).principal, 'DEPT-1');
    expect(c.goal?.children.closed).toBe(1);
    expect(c.goal?.children.rows).toEqual([expect.objectContaining({ key: 'ADA-1', title: 'Lead the migration', share: 50, progress: 0.4, closed: true })]);
    expect(await reads(t, cy.principal, 'ADA-1')).toBe(false);
    expect((await readText(t.ctx, cy.principal, ['ADA-1#measure'])).text).not.toContain('Private detail.');
  });
});

describe("a goal kind's goals block (VAN-3108)", () => {
  test('a category off the list is flagged, never refused', async () => {
    const { t, ada } = await world();
    await put(t.ctx, ada.principal, { kind: 'DEPT', title: 'Ship faster', labels: { year: 2027, category: 'Delivery' } }, 'd1');
    await put(t.ctx, ada.principal, { kind: 'DEPT', title: 'Throw a party', labels: { year: 2027, category: 'Fun' } }, 'd2');
    expect((await card(t, ada.principal, 'DEPT-1')).goal?.category).toBeUndefined();
    expect((await card(t, ada.principal, 'DEPT-2')).goal?.category).toBe("category Fun is not one of its kind's: Growth, Delivery");
  });

  test('a kind that takes no contributors refuses a personal goal under it, and only a goal kind takes the block', async () => {
    const { t, ada, mine } = await world();
    const a = ada.principal;
    const board = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Board' }) })).body as { slug: string }).slug;
    await kind(t, ada.headers, board, 'title: Board goals\nkind: { prefix: BRD, name: Board goals, base: goal, goals: { contributors: false } }\nviews: []\n');
    await put(t.ctx, a, { kind: 'BRD', title: 'Grow revenue', labels: { year: 2027 } }, 'b1');
    await put(t.ctx, a, { kind: 'PER', title: 'Sell more', labels: { year: 2027 } }, 'p1');
    expect((await refusal(link(t.ctx, a, 'ADA-1', { rel: 'part-of', target: 'BRD-1', share: 10 }, 'l1'))).message).toContain('takes no contributors');
    expect((await refusal(put(t.ctx, a, { kind: 'PER', title: 'Sell even more', parent: 'BRD-1' }, 'p2'))).message).toContain('takes no contributors');
    await put(t.ctx, a, { kind: 'DEPT', title: 'Team sells more', labels: { year: 2027 } }, 'd1');
    expect((await link(t.ctx, a, 'DEPT-1', { rel: 'part-of', target: 'BRD-1', share: 10 }, 'l2')).line).toBe('DEPT-1 part-of BRD-1, a share of 10');
    const bad = await t.json(`/api/v1/workspaces/${mine}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Tasks\nkind: { prefix: TASK, name: Tasks, base: work-item, goals: { contributors: false } }\nviews: []\n' }) });
    expect(JSON.stringify(bad.body)).toContain('only a kind built on goal takes');
  });
});
