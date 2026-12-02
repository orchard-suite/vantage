/** Limits on work in flight (VAN-3043): a board marks a state past its limit, a person's move still lands, and the agent queue gives out no item whose work would start in a full state. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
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

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const other = await t.bearer('other-agent');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: FLOW }) })).status).toBe(201);
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $1, 'author' from workspaces where slug = $2", [other.principal.userId, ws.slug]);
  for (const [i, title] of ['Cache the prices', 'Read through the cache', 'Retire the old reports'].entries()) {
    await put(t.ctx, me.principal, { kind: 'FLW', title, owner: 'other-agent@example.com' }, `p${i}`);
    await put(t.ctx, other.principal, { item: `FLW-${i + 1}`, delegate: true }, `d${i}`);
  }
  const board = async (): Promise<string> => (await t.app.request(`/w/${ws.slug}?tab=work&kind=FLW&view=board`, { headers: me.headers })).text();
  return { t, me, other, board };
}

describe('limits on work in flight (VAN-3043)', () => {
  test("the queue holds back what would start in a full state and says why; work already in flight is still offered", async () => {
    const { t, me, other } = await seeded();
    expect((await queue(t.ctx, other.principal)).cards.map((c) => c.key)).toEqual(['FLW-1', 'FLW-2', 'FLW-3']);
    await move(t.ctx, me.principal, 'FLW-1', { to: 'doing' }, 'm1');
    const q = await queue(t.ctx, other.principal);
    expect(q.cards.map((c) => c.key)).toEqual(['FLW-1']);
    expect(q.limited).toBe(2);
    expect(queueText(q)).toContain('2 more wait: the state their work starts in is at its limit on work in flight');
    await move(t.ctx, me.principal, 'FLW-1', { to: 'done' }, 'm2');
    expect((await queue(t.ctx, other.principal)).cards.map((c) => c.key)).toEqual(['FLW-2', 'FLW-3']);
  });

  test("a person's move past the limit lands, and the board marks the state on every view of it", async () => {
    const { t, me, board } = await seeded();
    await move(t.ctx, me.principal, 'FLW-1', { to: 'doing' }, 'm1');
    expect(await board()).toContain('<span class="bd-lim" title="1 in flight, limit 1">1/1</span>');
    await move(t.ctx, me.principal, 'FLW-2', { to: 'doing' }, 'm2');
    const over = await board();
    expect(over).toContain('<span class="bd-lim over" title="2 in flight, limit 1: past its limit">2/1</span>');
    expect(over).toContain('bd-col bd-over');
  });
});
