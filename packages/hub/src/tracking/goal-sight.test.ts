/** A goal's line of sight (VAN-2035): a reader of one goal sees every goal above it and beside it, a little of each, and nothing more of one they may not open. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import type { HttpError } from '../http.ts';
import { setArea } from '../areas/area.ts';
import { read as readText } from '../text/read.ts';
import { findItem } from './access.ts';
import { get } from './read.ts';
import { link, put } from './write.ts';
import { measure } from './measure.ts';
import { sightOf, type SightGoal } from './goal-sight.ts';
import { fractions } from './goal-parts.ts';

/**
 * A company goal, two department goals under it, and two team goals under
 * the first department goal. Ada keeps every space. Bob owns one team goal
 * and belongs to no space, so that goal is the only one he may open.
 */
const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const a = ada.principal;
  for (const [name, prefix] of [['Company', 'ORG'], ['Platform', 'DEPT'], ['Checkout Team', 'TEAM']] as const) {
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name }) })).body as { slug: string };
    const yaml = `title: ${name} goals\nkind: { prefix: ${prefix}, name: ${name} goals, base: goal }\nviews: []\n`;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  }
  const period = { start: '2026-01-01', end: '2026-12-31' };
  await put(t.ctx, a, { kind: 'ORG', title: 'Grow the business', owner: 'ada@example.com', labels: period }, 'o1');
  await put(t.ctx, a, { kind: 'DEPT', title: 'Cut cloud spend', owner: 'ada@example.com', labels: period }, 'd1');
  await put(t.ctx, a, { kind: 'DEPT', title: 'Hire well', owner: 'ada@example.com', labels: period }, 'd2');
  await put(t.ctx, a, { kind: 'TEAM', title: 'Lead the migration', owner: 'bob@example.com', labels: { ...period, baseline: 0, target: 10 } }, 't1');
  await put(t.ctx, a, { kind: 'TEAM', title: 'Deploy daily', owner: 'ada@example.com', labels: { ...period, baseline: 0, target: 10 } }, 't2');
  await link(t.ctx, a, 'DEPT-1', { rel: 'part-of', target: 'ORG-1', share: 25 }, 'l1');
  await link(t.ctx, a, 'DEPT-2', { rel: 'part-of', target: 'ORG-1', share: 75 }, 'l2');
  await link(t.ctx, a, 'TEAM-1', { rel: 'part-of', target: 'DEPT-1', share: 30 }, 'l3');
  await link(t.ctx, a, 'TEAM-2', { rel: 'part-of', target: 'DEPT-1', share: 70 }, 'l4');
  await measure(t.ctx, a, 'TEAM-1', { value: 5, note: 'Half the services moved.' }, 'm1');
  await measure(t.ctx, a, 'TEAM-2', { value: 10, note: 'Every service deploys daily.' }, 'm2');
  return { a, bob };
});

async function seeded() {
  const t = await base();
  const { a, bob } = t.made;
  const sight = async (p: typeof a, key: string) => sightOf(t.ctx, p, (await findItem(t.ctx, p, key)).item, '2026-07-01');
  /** Puts a goal in Ada's protected area, as a move into it leaves it. */
  const protect = async (key: string): Promise<void> => {
    const slug = await t.ctx.db.transaction((tx) => setArea(tx, t.ctx.log, DEFAULT_ORG, a.userId, true));
    await t.ctx.db.query('update item_rows set workspace_id = (select id from workspaces where slug = $1) where key = $2', [slug, key]);
  };
  return { t, ada: a, bob: bob.principal, sight, protect };
}

describe("a goal's line of sight", () => {
  test('the share rule gives each contributor its fraction of the parent', () => {
    expect(fractions([30, 70])).toEqual([0.3, 0.7]);
    expect(fractions([undefined, undefined, undefined, undefined])).toEqual([0.25, 0.25, 0.25, 0.25]);
    // Once any is weighted, one with no weight counts for nothing.
    expect(fractions([undefined, 25, 75])).toEqual([0, 0.25, 0.75]);
    expect(fractions([])).toEqual([]);
    expect(fractions([0, 0])).toEqual([]);
  });

  test('a reader with no access to the parents reads the line to the top, with the goals beside each one', async () => {
    const { t, bob, sight } = await seeded();
    const text = (await readText(t.ctx, bob, ['TEAM-1#line'])).text;
    expect(text).toContain('TEAM-1 line of sight: it carries 7.5% of ORG-1 (Grow the business)');
    expect(text).toContain('DEPT-1  draft  Cut cloud spend  owner ada@example.com  2026-01-01 to 2026-12-31');
    expect(text).toContain('TEAM-1 is share 30 of it, 30% of it by the rollup');
    expect(text).toContain('beside TEAM-1 under DEPT-1: 1');
    expect(text).toContain('TEAM-2  draft  Deploy daily  owner ada@example.com');
    expect(text).toContain('ORG-1  draft  Grow the business');
    expect(text).toContain('DEPT-1 is share 25 of it, 25% of it by the rollup');
    expect(text).toContain('beside DEPT-1 under ORG-1: 1');
    expect(text).toContain('DEPT-2  draft  Hire well');
    expect(text).toContain('(you may not open it)');

    const s = await sight(bob, 'TEAM-1');
    const dept = s.above[0]!;
    const org = dept.above[0]!;
    expect([dept.goal?.key, dept.share, dept.carries, dept.beside.map((b) => [b.goal?.key, b.share])]).toEqual(['DEPT-1', 30, 0.3, [['TEAM-2', 70]]]);
    expect([org.goal?.key, org.share, org.carries, org.beside.map((b) => [b.goal?.key, b.share]), org.above]).toEqual(['ORG-1', 25, 0.25, [['DEPT-2', 75]], []]);
    expect(s.tops.map((x) => [x.goal?.key, x.carries])).toEqual([['ORG-1', 0.075]]);
    // The parent's progress is its children's by share, 0.3 * 0.5 + 0.7 * 1, with its pace half way through its year.
    expect([dept.goal?.progress, Math.round(dept.goal!.pace! * 100), dept.goal?.behind, dept.goal?.closed]).toEqual([0.85, 50, undefined, true]);
    expect(dept.beside[0]!.goal?.progress).toBe(1);
  });

  test('a reader sees only the key, title, owner, state, period, share, and progress of a goal they may not open', async () => {
    const { t, bob, sight } = await seeded();
    const s = await sight(bob, 'TEAM-1');
    const shown: (keyof SightGoal)[] = ['key', 'title', 'workspace', 'state', 'class', 'owner', 'period', 'progress', 'attributed', 'attested', 'pace', 'behind', 'closed'];
    const goals = [s.above[0]!.goal!, s.above[0]!.beside[0]!.goal!, s.above[0]!.above[0]!.goal!];
    for (const g of goals) expect(Object.keys(g).filter((k) => !shown.includes(k as keyof SightGoal))).toEqual([]);
    // The line opens no goal: its text, notes, measures, and files stay with its own readers.
    for (const address of ['DEPT-1', 'DEPT-1#notes', 'DEPT-1#measure', 'DEPT-1#files', 'DEPT-1#line', 'TEAM-2#measure', 'ORG-1#toward']) {
      const said = await readText(t.ctx, bob, [address]).then((r) => r.text, (e: HttpError) => e.message);
      expect(said).toContain(`no item ${address.split('#')[0]} that you may see`);
    }
    expect(JSON.stringify(s)).not.toContain('Every service deploys daily.');
  });

  test('a goal in a protected area is counted with its share and never named', async () => {
    const { t, ada, bob, sight, protect } = await seeded();
    await protect('TEAM-2');
    const beside = (await sight(bob, 'TEAM-1')).above[0]!.beside;
    expect(beside).toEqual([{ share: 70 }]);
    const text = (await readText(t.ctx, bob, ['TEAM-1#line'])).text;
    expect(text).toContain('a goal in a protected area, counted and not named; share 70');
    expect(text).not.toContain('TEAM-2');
    expect(text).not.toContain('Deploy daily');
    // It still rolls up, so the line above carries what it did.
    expect(text).toContain('it carries 7.5% of ORG-1 (Grow the business)');
    // The person cleared for the area reads it by name.
    expect((await sight(ada, 'TEAM-1')).above[0]!.beside.map((b) => b.goal?.key)).toEqual(['TEAM-2']);

    // A parent in a protected area is a step with no name, and the line goes on above it.
    await protect('DEPT-1');
    const s = await sight(bob, 'TEAM-1');
    expect([s.above[0]!.goal, s.above[0]!.share, s.above[0]!.above[0]!.goal?.key]).toEqual([undefined, 30, 'ORG-1']);
    expect(s.tops.map((x) => [x.goal?.key, x.carries])).toEqual([['ORG-1', 0.075]]);
    const [c] = await get(t.ctx, bob, ['TEAM-1']);
    if (!c || !('card' in c)) throw new Error('no card');
    expect(c.card.goal?.parents).toEqual([]);
    expect((await readText(t.ctx, bob, ['TEAM-1'])).text).not.toContain('Cut cloud spend');
  });

  test("a parent's reader counts a child in a protected area and never names it", async () => {
    const { t, protect } = await seeded();
    const cy = await t.bearer('cy');
    const ws = await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'platform'");
    await t.ctx.db.query('insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ($1, $2, $3, $4, $5, $6)', ['g-cy', DEFAULT_ORG, ws[0]!.id, 'viewer', 'user', cy.principal.userId]);
    await protect('TEAM-2');
    const [c] = await get(t.ctx, cy.principal, ['DEPT-1']);
    if (!c || !('card' in c)) throw new Error('no card');
    expect(c.card.goal?.children).toMatchObject({ total: 2, hidden: 1, closed: 1 });
    expect(c.card.goal?.children.rows.map((r) => r.key)).toEqual(['TEAM-1']);
    // The hidden child still rolls up: 0.3 * 0.5 + 0.7 * 1.
    expect(c.card.goal?.progress).toBe(0.85);
    const text = (await readText(t.ctx, cy.principal, ['DEPT-1'])).text;
    expect(text).toContain('2 child goals (1 in a protected area, counted and not named)');
    expect(text).not.toContain('Deploy daily');
  });

  test('a goal under two parents has a line through each, and a goal under none says so', async () => {
    const { t, ada, bob, sight } = await seeded();
    await link(t.ctx, ada, 'TEAM-1', { rel: 'part-of', target: 'DEPT-2', share: 100 }, 'l5');
    const s = await sight(bob, 'TEAM-1');
    expect(s.above.map((x) => [x.goal?.key, x.carries])).toEqual([['DEPT-1', 0.3], ['DEPT-2', 1]]);
    // The lines meet at the top: 0.3 * 0.25 + 1 * 0.75.
    expect(s.tops.map((x) => [x.goal?.key, x.carries])).toEqual([['ORG-1', 0.825]]);
    expect((await readText(t.ctx, ada, ['ORG-1#line'])).text).toContain('ORG-1 is part of no goal, so it is the top of its own line');
  });
});
