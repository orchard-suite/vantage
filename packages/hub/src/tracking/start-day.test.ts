/** Any item carries the day it starts and the day it is due (VAN-3140): before its start day it waits on the date, its owner may start it early, past its due day it is overdue, and a parent rolls its parts' days up. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { HttpError } from '../http.ts';
import { addDays } from './due.ts';
import { findItem } from './access.ts';
import { hasFact } from './facts.ts';
import { cardOf } from './read.ts';
import { move, put } from './write.ts';
import { claim } from './work.ts';
import { fileStep } from './step-task.ts';
import { queue } from './queue.ts';
import { mine } from './mine.ts';

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop roadmap\nkind: { prefix: SR, name: Shop roadmap, base: roadmap-item, parts: [SW] }\nviews: []\n',
  'title: Tasks\nkind: { prefix: ST, name: Tasks, base: task }\nviews: []\n',
];

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'claude-code', host: 'laptop-1' });
  const session = { ...ada.principal, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp' as const, run: 'run-aaaa1111' };
  const today = (await t.ctx.db.query<{ d: string }>('select hub_today() as d'))[0]!.d;
  return { ada, session, today };
});

async function seeded() {
  const t = await base();
  const { ada, session, today } = t.made;
  const item = async (key: string) => (await findItem(t.ctx, ada.principal, key)).item;
  /** The hub's day as the clock would read it: the wait closes with no event, as the clock moves. */
  const clock = (day: string) => t.ctx.db.query(`create or replace function hub_today() returns text language sql stable as $$ select '${day}'::text $$`);
  return { t, ada, session, today, item, clock };
}

describe('the day an item starts', () => {
  test('before it, the item waits on the date: blocked, never freed, out of the queue and off its owner\'s Inbox; on the day, the wait closes by itself and it is freed', async () => {
    const { t, ada, session, today, item, clock } = await seeded();
    const tomorrow = addDays(today, 1);
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Swap the card reader', owner: 'me', delegate: true, labels: { start: tomorrow } }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'ST', title: 'Call the bank', owner: 'me', labels: { start: tomorrow } }, 'p2');
    const sw = await item('ADA-1');
    expect([await hasFact(t.ctx.db, sw.id, 'blocked'), await hasFact(t.ctx.db, sw.id, 'freed')]).toEqual([true, false]);
    expect((await queue(t.ctx, session)).cards.map((c) => c.key)).toEqual([]);
    expect((await cardOf(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, 'ADA-2'))).turn).toMatch(new RegExp(`^the day it starts, ${tomorrow}; .+ may start it early$`));
    expect((await mine(t.ctx, ada.principal)).waiting.rows.map((r) => r.key)).not.toContain('ADA-2');
    // The clock reaches the day: no event, and the item is free to start and offered.
    const events = async () => (await t.ctx.db.query('select 1 from item_events where item_id = $1', [sw.id])).length;
    const before = await events();
    await clock(tomorrow);
    expect([await hasFact(t.ctx.db, sw.id, 'blocked'), await hasFact(t.ctx.db, sw.id, 'freed')]).toEqual([false, true]);
    expect((await queue(t.ctx, session)).cards.map((c) => c.key)).toEqual(['ADA-1']);
    expect(await events()).toBe(before);
  });

  test('on the day, a task is its owner\'s to do, in their Inbox', async () => {
    const { t, ada, today } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'ST', title: 'Call the bank', owner: 'me', labels: { start: today } }, 'p1');
    expect((await cardOf(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, 'ADA-1'))).turn).toContain('to do it and mark it done');
    expect((await mine(t.ctx, ada.principal)).waiting.rows.map((r) => r.key)).toContain('ADA-1');
  });

  test('its owner may start it, or finish it, early: that clears the wait, and the day stays in its history', async () => {
    const { t, ada, today, item } = await seeded();
    const later = addDays(today, 5);
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Swap the card reader', owner: 'me', labels: { start: later } }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'ST', title: 'Call the bank', owner: 'me', labels: { start: later } }, 'p2');
    await claim(t.ctx, ada.principal, 'ADA-1', undefined, 'c1');
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'doing' }, 'm1');
    const sw = await item('ADA-1');
    expect([sw.class, sw.labels['start'], await hasFact(t.ctx.db, sw.id, 'blocked')]).toEqual(['in-progress', later, false]);
    await move(t.ctx, ada.principal, 'ADA-2', { to: 'done' }, 'm2');
    const st = await item('ADA-2');
    expect([st.class, st.labels['start']]).toEqual(['done', later]);
    const made = await t.ctx.db.query<{ start: string }>("select data -> 'labels' ->> 'start' as start from item_events where item_id = $1 and type = 'created'", [st.id]);
    expect(made.map((r) => r.start)).toEqual([later]);
  });

  test('a start day after the due day, or no day at all, is refused', async () => {
    const { t, ada } = await seeded();
    expect((await refusal(put(t.ctx, ada.principal, { kind: 'SW', title: 'Swap the card reader', labels: { start: '2026-12-20', due: '2026-12-10' } }, 'p1'))).status).toBe(400);
    expect((await refusal(put(t.ctx, ada.principal, { kind: 'SW', title: 'Swap the card reader', labels: { start: 'Thursday' } }, 'p2'))).status).toBe(400);
  });
});

describe('the day an item is due', () => {
  test('an open item of any kind past it is overdue on its owner\'s Inbox; it never holds the work back', async () => {
    const { t, ada, today, item } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Swap the card reader', owner: 'me', labels: { due: addDays(today, -1) } }, 'p1');
    const card = await cardOf(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, 'ADA-1'));
    expect(card.due).toMatchObject({ date: addDays(today, -1), overdue: true });
    expect((await mine(t.ctx, ada.principal)).due.rows.map((r) => r.key)).toEqual(['ADA-1']);
    expect(await hasFact(t.ctx.db, (await item('ADA-1')).id, 'blocked')).toBe(false);
  });
});

describe('a parent', () => {
  test('shows the earliest start among its open parts still waiting on their day, and the latest due', async () => {
    const { t, ada, today } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SR', title: 'Open the shop', owner: 'me' }, 'p0');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Paint the walls', parent: 'ADA-1', labels: { start: addDays(today, 3), due: addDays(today, 6) } }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Hang the sign', parent: 'ADA-1', labels: { start: addDays(today, 2), due: addDays(today, 9) } }, 'p2');
    // A part whose day has come is free, not waiting: its start is not the parent's.
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Sweep up', parent: 'ADA-1', labels: { start: today } }, 'p3');
    const card = await cardOf(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, 'ADA-1'));
    expect(card.partDays).toEqual({ start: addDays(today, 2), due: addDays(today, 9) });
  });
});

describe('a step a person must do', () => {
  test('carries the day it starts and the day it is due, set in the same act', async () => {
    const { t, ada, session, today, item } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
    const filed = await fileStep(t.ctx, session, 'ADA-1', { title: 'Swap the disk in the change window', start: addDays(today, 2), due: addDays(today, 3) }, 's1');
    const step = await item(/waits on (ADA-\d+)/.exec(filed.line)![1]!);
    expect(step.labels).toMatchObject({ start: addDays(today, 2), due: addDays(today, 3) });
    expect(await hasFact(t.ctx.db, step.id, 'blocked')).toBe(true);
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { title: 'Another step', start: 'Thursday' }, 's2'))).status).toBe(400);
    expect((await refusal(fileStep(t.ctx, session, 'ADA-1', { title: 'Another step', start: addDays(today, 3), due: addDays(today, 2) }, 's3'))).status).toBe(400);
  });
});
