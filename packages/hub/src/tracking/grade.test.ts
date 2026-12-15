/** Done means done for everyone, and every done item carries an evidence grade (VAN-3079). */
import { describe, expect, test } from 'bun:test';
import { headVersionOf, world } from '../testing.ts';
import { findItem } from './access.ts';
import { get, history } from './read.ts';
import { hold, link, move, put } from './write.ts';
import { hasFact } from './facts.ts';
import { backfillGrades, rebuild } from './store.ts';
import { roadmapOf } from './roadmap-view.ts';
import { gradeOfMove, weakest } from './grade.ts';

/** A finance team's own work, by hand: a person closes it, or submits it and approves it. */
const finance = (review = 'in-progress') => `title: Close work
kind: { prefix: FIN, name: Close work, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How close work moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: review, text: In review, class: ${review} }
      - { id: closed, text: Closed, class: done }
    moves:
      - { from: open, to: review, label: submit, who: [author] }
      - { from: review, to: closed, label: approve, who: [author], approval: true, self_approve: true }
      - { from: open, to: closed, label: close, who: [author] }
`;
const PLAN = `title: Close plan
kind: { prefix: PLAN, name: Close plan, base: roadmap-item, parts: [FIN] }
views: []
`;
const MILESTONES = `title: Close dates
kind: { prefix: MS, name: Close dates, base: milestone }
views: []
`;

const base = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  for (const yaml of [finance(), PLAN, MILESTONES]) expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  return { me, ws };
});

async function seeded() {
  const t = await base();
  const { me, ws } = t.made;
  const item = async (key: string) => (await findItem(t.ctx, me.principal, key)).item;
  return { t, p: me.principal, me, ws, item };
}

describe('grades', () => {
  test('proof is proven, an approval approved, any other move attested; a parent is as sure as its least sure part', () => {
    expect(gradeOfMove({ who: ['proof'] })).toBe('proven');
    expect(gradeOfMove({ who: ['author'], approval: true })).toBe('approved');
    expect(gradeOfMove({ who: ['holder'] })).toBe('attested');
    expect(weakest(['proven', 'approved'])).toBe('approved');
    expect(weakest(['proven', 'attested', 'approved'])).toBe('attested');
    expect(weakest([])).toBe('proven');
  });
});

describe('done means done for everyone (VAN-3079)', () => {
  test('a team that works by hand finishes its work, and each done says how sure it is', async () => {
    const { t, p, item } = await seeded();
    await put(t.ctx, p, { kind: 'FIN', title: 'Reconcile the bank account' }, 'f1');
    await put(t.ctx, p, { kind: 'FIN', title: 'Accrue the payroll' }, 'f2');
    expect((await move(t.ctx, p, 'AUTH-1', { to: 'closed' }, 'm1')).line).toContain('done, attested');
    await move(t.ctx, p, 'AUTH-2', { to: 'review' }, 'm2');
    expect((await move(t.ctx, p, 'AUTH-2', { to: 'closed' }, 'm3')).line).toContain('done, approved');
    expect([(await item('AUTH-1')).grade, (await item('AUTH-2')).grade]).toEqual(['attested', 'approved']);
    const [card] = await get(t.ctx, p, ['AUTH-2']);
    expect(card && 'card' in card ? card.card.grade : undefined).toBe('approved');
    // Reopened work has no grade until it is done again.
    await put(t.ctx, p, { kind: 'FIN', title: 'Open still' }, 'f3');
    expect((await item('AUTH-3')).grade).toBeNull();
    // The log folds to what the table holds.
    for (const k of ['AUTH-1', 'AUTH-2']) {
      const r = await rebuild(t.ctx.db, (await item(k)).id);
      expect(r.folded?.grade).toBe(r.stored?.grade ?? null);
    }
  });

  test('a roadmap item reported done stands in Done, waits on the proof it names, and its proof certifies it', async () => {
    const { t, p, item } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Close November' }, 'r1');
    await put(t.ctx, p, { kind: 'FIN', title: 'Approve the close', parent: 'AUTH-1' }, 'f1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Nothing proves this' }, 'r2');
    await move(t.ctx, p, 'AUTH-1', { to: 'reported', note: 'closed on the call' }, 'm1');
    await move(t.ctx, p, 'AUTH-3', { to: 'reported', note: 'done by hand' }, 'm2');
    const [one, two] = [await item('AUTH-1'), await item('AUTH-3')];
    expect([one.state, one.class, one.grade]).toEqual(['reported', 'done', 'attested']);
    expect(await hasFact(t.ctx.db, one.id, 'unproven')).toBe(true);
    // An item that names no proof is done on someone's word, and nothing more will come.
    expect(await hasFact(t.ctx.db, two.id, 'unproven')).toBe(false);
    const road = await roadmapOf(t.ctx, p, 'PLAN');
    const drawn = Object.fromEntries(road.items.map((i) => [i.key, { lane: i.lane, by: i.endedBy, awaits: i.awaitsProof ?? false }]));
    expect(drawn).toMatchObject({ 'AUTH-1': { by: 'attested', awaits: true }, 'AUTH-3': { by: 'attested', awaits: false } });
    const [card] = await get(t.ctx, p, ['AUTH-1']);
    expect(card && 'card' in card ? card.card.awaitsProof : undefined).toBe(true);

    // Its part is approved: proof certifies it, and it is only as sure as that part.
    await move(t.ctx, p, 'AUTH-2', { to: 'review' }, 'm3');
    expect((await item('AUTH-1')).state).toBe('reported');
    await move(t.ctx, p, 'AUTH-2', { to: 'closed' }, 'm4');
    const shipped = await item('AUTH-1');
    expect([shipped.state, shipped.grade]).toEqual(['shipped', 'approved']);
    expect(await hasFact(t.ctx.db, shipped.id, 'unproven')).toBe(false);
  });

  test('a milestone met on its items rises with them when their proof gets surer', async () => {
    const { t, p, item } = await seeded();
    await put(t.ctx, p, { kind: 'MS', title: 'Books closed' }, 'ms');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Close November' }, 'r1');
    await put(t.ctx, p, { kind: 'FIN', title: 'Approve the close', parent: 'AUTH-2' }, 'f1');
    await link(t.ctx, p, 'AUTH-2', { rel: 'toward', target: 'AUTH-1' }, 'l1');
    await move(t.ctx, p, 'AUTH-2', { to: 'reported', note: 'closed on the call' }, 'm1');
    const met = await item('AUTH-1');
    expect([met.state, met.grade]).toEqual(['shipped', 'attested']);
    await move(t.ctx, p, 'AUTH-3', { to: 'review' }, 'm2');
    await move(t.ctx, p, 'AUTH-3', { to: 'closed' }, 'm3');
    const surer = await item('AUTH-1');
    expect([surer.state, surer.grade]).toEqual(['shipped', 'approved']);
    expect((await history(t.ctx, await findItem(t.ctx, p, 'AUTH-1'))).lines.join('\n')).toContain('the hub: approved it as done');
    const r = await rebuild(t.ctx.db, surer.id);
    expect(r.folded?.grade).toBe('approved');
  });

  test('a kind that moves a state into another class restates its items there, keeping when they got there', async () => {
    const { t, p, me, ws, item } = await seeded();
    await put(t.ctx, p, { kind: 'FIN', title: 'Waiting on the auditor' }, 'f1');
    await move(t.ctx, p, 'AUTH-1', { to: 'review' }, 'm1');
    const before = await item('AUTH-1');
    expect(before.class).toBe('in-progress');
    const slug = (await t.ctx.db.query<{ slug: string }>("select d.slug from documents d join item_kinds k on k.document_id = d.id where k.id = (select kind_id from key_codes where code = 'FIN')"))[0]!.slug;
    const saved = await t.json(`/api/v1/workspaces/${ws}/documents/${slug}`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ yaml: finance('done'), expectedVersion: await headVersionOf(t, ws, slug) }) });
    expect(saved.status).toBe(200);
    const after = await item('AUTH-1');
    expect([after.state, after.class, after.grade, after.stateSince, after.enteredFrom]).toEqual(['review', 'done', 'attested', before.stateSince, before.enteredFrom]);
    expect((await history(t.ctx, await findItem(t.ctx, p, 'AUTH-1'))).lines.join('\n')).toContain('updated it after its steps changed');
    const r = await rebuild(t.ctx.db, after.id);
    expect([r.folded?.class, r.folded?.grade, r.folded?.stateSince]).toEqual(['done', 'attested', before.stateSince]);
  });

  test('a done item from before grades takes the grade its log folds to', async () => {
    const { t, p, item } = await seeded();
    await put(t.ctx, p, { kind: 'FIN', title: 'Pay the vendor' }, 'f1');
    await move(t.ctx, p, 'AUTH-1', { to: 'review' }, 'm1');
    await move(t.ctx, p, 'AUTH-1', { to: 'closed' }, 'm2');
    await t.ctx.db.query("update items set grade = null where key = 'AUTH-1'");
    expect(await backfillGrades(t.ctx.db)).toBe(1);
    expect((await item('AUTH-1')).grade).toBe('approved');
    expect(await backfillGrades(t.ctx.db)).toBe(0);
  });
});
