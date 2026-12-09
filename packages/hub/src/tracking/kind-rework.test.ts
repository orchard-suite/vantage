/** A kind whose lifecycle changes works its open items out again under the moves it draws now (VAN-3136). */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, headVersionOf, type TestApp } from '../testing.ts';
import { findItem } from './access.ts';
import { reworkKind } from './worked.ts';
import { move, put } from './write.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

/** A team's work, drawn in its own lifecycle, with no move back when nobody is on it. */
const DRAWN = `title: House work
kind: { prefix: HW, name: House work, base: work-item, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How house work moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: doing, text: Doing, class: in-progress }
      - { id: done, text: Done, class: done }
      - { id: dropped, text: Dropped, class: parked }
    moves:
      - { from: open, to: doing, label: start }
      - { from: doing, to: done, label: finish, who: [holder] }
      - { from: open, to: dropped, label: drop, needs: [note] }
      - { from: doing, to: dropped, label: drop, needs: [note] }
`;

const STOPS = DRAWN.replace('      - { from: open, to: dropped', '      - { from: doing, to: open, label: work stops, who: [proof] }\n      - { from: open, to: dropped');

describe('a lifecycle that changes', () => {
  test('queues its open items once the save commits, and the pass puts one nobody is on back where its work starts', async () => {
    const t = await testApp();
    opened.push(t);
    const owner = await t.bearer('author');
    const ws = ((await t.json('/api/v1/workspaces', { headers: owner.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml: DRAWN }) })).status).toBe(201);
    const slug = (await t.ctx.db.query<{ slug: string }>("select d.slug from documents d join item_kinds k on k.document_id = d.id where k.id = (select kind_id from key_codes where code = 'HW')"))[0]!.slug;
    const a = owner.principal;
    await put(t.ctx, a, { kind: 'HW', title: 'Fix the gate' }, 'p1');
    await move(t.ctx, a, 'AUTH-1', { to: 'doing' }, 'm1');
    // The kind draws no way back, so starting it holds nothing and it stands in Doing with nobody on it.
    expect((await findItem(t.ctx, a, 'AUTH-1')).item).toMatchObject({ state: 'doing', holders: [] });

    const saved = await t.json(`/api/v1/workspaces/${ws}/documents/${slug}`, { method: 'PUT', headers: owner.headers, body: JSON.stringify({ yaml: STOPS, expectedVersion: await headVersionOf(t, ws, slug) }) });
    expect(saved.status).toBe(200);
    const queued = await t.ctx.db.query<{ payload: { kind: string } }>("select payload from jobs where kind = 'kind-rework' and state = 'queued'");
    expect(queued).toHaveLength(1);

    expect(await reworkKind(t.ctx, a.orgId, queued[0]!.payload.kind)).toHaveLength(1);
    expect((await findItem(t.ctx, a, 'AUTH-1')).item.state).toBe('open');
  });
});
