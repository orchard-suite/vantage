/** Limits on work in flight (VAN-3043): a board marks a state past its limit, a person's move still lands, and the agent queue gives out no item whose work would start in a full state. */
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
  const board = async () => (await workPage(t, `/w/${ws.slug}?tab=work&kind=FLW&view=board`, me.headers)).list?.source.groupings.find((g) => g.id === 'state')?.groups.find((g) => g.id === 'doing')?.limit;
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
