/** The agent queue: limits on work in flight (VAN-3043), where a board marks a state past its limit, a person's move still lands, and no item is given out whose work would start in a full state; and the owner's order (VAN-3061), with the backlog left out. */
import { describe, expect, test } from 'bun:test';
import { workPage, world } from '../testing.ts';
import { queue, queueText } from './queue.ts';
import { move, put } from './write.ts';

const FLOW = `title: Flow work
kind:
  prefix: FLW
  name: Flow work
  lifecycle: flow
views:
  - id: flow
    kind: lifecycle
    title: How work moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: doing, text: Doing, class: in-progress, limit: 1 }
      - { id: done, text: Done, class: done }
    moves:
      - { from: open, to: doing, label: start }
      - { from: doing, to: done, label: finish }
`;

const base = world(async (t) => {
  const me = await t.bearer('author');
  const other = await t.bearer('other-agent');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: FLOW }) })).status).toBe(201);
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $1, 'author' from workspaces where slug = $2", [other.principal.userId, ws.slug]);
  for (const [i, title] of ['Cache the prices', 'Read through the cache', 'Retire the old reports'].entries()) {
    await put(t.ctx, me.principal, { kind: 'FLW', title, owner: 'other-agent@example.com' }, `p${i}`);
    await put(t.ctx, other.principal, { item: `AUTH-${i + 1}`, delegate: true }, `d${i}`);
  }
  return { me, other, ws };
});

async function seeded() {
  const t = await base();
  const { me, other, ws } = t.made;
  // The board by its states, and the view it opens on, whose In progress column holds Doing alone and so keeps its limit.
  const groups = async (view: string) => (await workPage(t, `/w/${ws.slug}?tab=work&kind=FLW&view=board${view}`, me.headers)).list?.source.groupings.find((g) => g.id === 'state')?.groups ?? [];
  const board = async () => {
    const byState = (await groups('&bv=all')).find((g) => g.id === 'doing')?.limit;
    const opened = (await groups('&bv=to-do-in-progress-done')).find((g) => g.text === 'In progress')?.limit;
    expect(opened).toEqual(byState);
    return byState;
  };
  return { t, me, other, board };
}

describe('limits on work in flight (VAN-3043)', () => {
  test("the queue holds back what would start in a full state and says why; work already in flight is still offered", async () => {
    const { t, me, other } = await seeded();
    expect((await queue(t.ctx, other.principal)).cards.map((c) => c.key)).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3']);
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'doing' }, 'm1');
    const q = await queue(t.ctx, other.principal);
    expect(q.cards.map((c) => c.key)).toEqual(['AUTH-1']);
    expect(q.limited).toBe(2);
    expect(queueText(q)).toContain('2 more wait: the state their work starts in is at its limit on work in flight');
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'done' }, 'm2');
    expect((await queue(t.ctx, other.principal)).cards.map((c) => c.key)).toEqual(['AUTH-2', 'AUTH-3']);
  });

  test("a person's move past the limit lands, and the board marks the state on every view of it", async () => {
    const { t, me, board } = await seeded();
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'doing' }, 'm1');
    expect(await board()).toEqual({ most: 1, now: 1 });
    await move(t.ctx, me.principal, 'AUTH-2', { to: 'doing' }, 'm2');
    expect(await board()).toEqual({ most: 1, now: 2 });
  });
});

const RANKED = `title: Ranked work
kind:
  prefix: RNK
  name: Ranked work
  lifecycle: flow
  labels:
    - { name: priority, type: choice, title: Priority, choices: [highest, high, medium, low, lowest] }
views:
  - id: flow
    kind: lifecycle
    title: How ranked work moves
    states:
      - { id: triage, text: Triage, class: not-started }
      - { id: ready, text: Ready, class: not-started }
      - { id: doing, text: Doing, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: triage, to: ready, label: approve, approval: true }
      - { from: ready, to: doing, label: start }
      - { from: doing, to: done, label: finish }
`;

const ranked = world(async (t) => {
  const me = await t.bearer('author');
  const other = await t.bearer('other-agent');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: RANKED }) })).status).toBe(201);
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $1, 'author' from workspaces where slug = $2", [other.principal.userId, ws.slug]);
  // Filed oldest first, so an order by age alone would give them out as written.
  const items: [string, Record<string, string>, boolean][] = [
    ['Approved, in no plan', {}, true],
    ['Not yet triaged', {}, false],
    ['In the draft, highest', { priority: 'highest' }, true],
    ['Running, low', { priority: 'low' }, true],
    ['Running, high', { priority: 'high' }, true],
  ];
  for (const [i, [title, labels, approved]] of items.entries()) {
    await put(t.ctx, me.principal, { kind: 'RNK', title, labels, owner: 'other-agent@example.com' }, `p${i}`);
    await put(t.ctx, other.principal, { item: `AUTH-${i + 1}`, delegate: true }, `d${i}`);
    if (approved) await move(t.ctx, other.principal, `AUTH-${i + 1}`, { to: 'ready' }, `a${i}`);
  }
  // A running plan holds two in its owner's order, and a draft holds one (VAN-3211).
  const plan = async (title: string): Promise<string> => (await put(t.ctx, me.principal, { kind: `${ws.slug}/plans`, title }, `plan-${title}`)).key;
  const [running, draft] = [await plan('Sprint 1'), await plan('Sprint 2')];
  for (const key of ['AUTH-5', 'AUTH-4']) await put(t.ctx, me.principal, { item: key, plan: running }, `in-${key}`);
  await put(t.ctx, me.principal, { item: 'AUTH-3', plan: draft }, 'in-AUTH-3');
  await move(t.ctx, me.principal, running, { to: 'running' }, 'run');
  return { me, other, running };
});

describe("the owner's order (VAN-3061)", () => {
  test('the queue gives a running plan\'s work first in its order, then a draft\'s, then the rest by priority, leaves the backlog out and counts it, and reads a person\'s change at once', async () => {
    const t = await ranked();
    const { me, other, running } = t.made;
    const q = await queue(t.ctx, other.principal);
    expect(q.cards.map((c) => c.key)).toEqual(['AUTH-5', 'AUTH-4', 'AUTH-3', 'AUTH-2']);
    expect(q.backlog).toBe(1);
    expect(queueText(q)).toContain('1 more are in the backlog');
    await put(t.ctx, me.principal, { item: 'AUTH-4', plan: running, place: 'first' }, 'r1');
    await put(t.ctx, me.principal, { item: 'AUTH-1', plan: running }, 'r2');
    const after = await queue(t.ctx, other.principal);
    expect(after.cards.map((c) => c.key)).toEqual(['AUTH-4', 'AUTH-5', 'AUTH-1', 'AUTH-3', 'AUTH-2']);
    expect(after.backlog).toBeUndefined();
  });
});
