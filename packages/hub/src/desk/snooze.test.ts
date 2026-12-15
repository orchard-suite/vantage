/** Snooze (VAN-3141): a person takes an item off their own Desk until a time; something that needs them wakes it; an item whose open parts all wait on a day snoozes itself. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { HttpError } from '../http.ts';
import { addDays } from '../tracking/due.ts';
import { put, move } from '../tracking/write.ts';
import { claim } from '../tracking/work.ts';
import { fileStep } from '../tracking/step-task.ts';
import { mine } from '../tracking/mine.ts';
import { ask } from '../tracking/questions.ts';
import { mineText } from '../tracking/mine.ts';
import { readDesk } from './read.ts';
import { openWork } from './held.ts';
import { SNOOZE_CHOICES, choicesOf, snooze, unsnooze, untilOf } from './snooze.ts';
import { dayOf } from '../day.ts';

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop roadmap\nkind: { prefix: SR, name: Shop roadmap, base: roadmap-item, parts: [SW] }\nviews: []\n',
  'title: Tasks\nkind: { prefix: ST, name: Tasks, base: task }\nviews: []\n',
];

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'claude-code', host: 'laptop-1' });
  const session = { ...ada.principal, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp' as const, run: 'run-aaaa1111' };
  const today = (await t.ctx.db.query<{ d: string }>('select hub_today() as d'))[0]!.d;
  const desk = async () => (await readDesk(t.ctx, ada.principal, (s) => s)).desk.rows.map((r) => r.key);
  /** The clock moves past every snooze: each ends now. */
  const later = () => t.ctx.db.query("update item_snoozes set until = now() - interval '1 second'");
  return { t, ada, ws, session, today, desk, later };
}

describe('the choices', () => {
  test('later today is hours on; tomorrow and a day are their start; next week is next Monday; a day not after today and an unknown choice are refused', () => {
    const now = Date.parse('2026-12-09T15:00:00Z'); // a Wednesday
    expect(untilOf('Later today', SNOOZE_CHOICES, now).toISOString()).toBe('2026-12-09T18:00:00.000Z');
    expect(untilOf('tomorrow', SNOOZE_CHOICES, now).toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(untilOf('Next week', SNOOZE_CHOICES, now).toISOString()).toBe('2026-12-14T00:00:00.000Z');
    expect(untilOf('2026-12-20', SNOOZE_CHOICES, now).toISOString()).toBe('2026-12-20T00:00:00.000Z');
    expect(() => untilOf('2026-12-09', SNOOZE_CHOICES, now)).toThrow('not after today');
    expect(() => untilOf('Someday', SNOOZE_CHOICES, now)).toThrow('pick Later today, Tomorrow, Next week, or a day');
    // A workspace's own list replaces the hub's.
    expect(choicesOf({ snooze: [{ label: 'After the release', days: 14 }] }).map((c) => c.label)).toEqual(['After the release']);
    expect(choicesOf({}).map((c) => c.label)).toEqual(['Later today', 'Tomorrow', 'Next week']);
  });

  test("a space's owner replaces its choices, and its snoozes offer them; null brings back the hub's", async () => {
    const { t, ada, ws } = await seeded();
    const set = (snooze: unknown) => t.json(`/api/v1/workspaces/${ws.slug}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ settings: { snooze } }) });
    expect((await set([{ label: 'After the release', days: 14 }])).status).toBe(200);
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Swap the card reader', owner: 'me' }, 'p1');
    expect((await refusal(snooze(t.ctx, ada.principal, 'ADA-1', 'Tomorrow'))).message).toContain('pick After the release');
    expect((await snooze(t.ctx, ada.principal, 'ADA-1', 'After the release')).status).toBe('done');
    expect((await set(null)).status).toBe(200);
    expect((await snooze(t.ctx, ada.principal, 'ADA-1', 'Tomorrow')).status).toBe('done');
  });
});

describe('a person snoozes an item', () => {
  test("it leaves that person's Inbox and lists, lists as snoozed, and returns on its day; nobody else's view moves and the item has no new event", async () => {
    const { t, ada, desk, later } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'ST', title: 'Call the bank', owner: 'me' }, 'p1');
    expect(await desk()).toEqual(['ADA-1']);
    const events = async () => (await t.ctx.db.query('select 1 from item_events')).length;
    const before = await events();
    expect((await snooze(t.ctx, ada.principal, 'ADA-1', 'Tomorrow')).line).toContain('ADA-1 is snoozed until');
    expect(await events()).toBe(before);
    expect(await desk()).toEqual([]);
    const m = await openWork(t.ctx, ada.principal);
    expect(m.owned.rows.map((r) => r.key)).toEqual([]);
    expect(m.snoozed?.map((s) => [s.key, s.auto ?? false])).toEqual([['ADA-1', false]]);
    expect(mineText(m)).toContain('Snoozed, out of your Inbox and lists');
    await later();
    expect(await desk()).toEqual(['ADA-1']);
    // It comes back as new: its row reads from when the snooze ended.
    const until = (await t.ctx.db.query<{ until: Date }>('select until from item_snoozes'))[0]!.until.toISOString();
    expect((await readDesk(t.ctx, ada.principal, (s) => s)).desk.rows[0]!.at).toBe(until);
  });

  test('unsnooze brings it back now; a closed item does not snooze', async () => {
    const { t, ada, desk } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'ST', title: 'Call the bank', owner: 'me' }, 'p1');
    await snooze(t.ctx, ada.principal, 'ADA-1', 'Next week');
    expect((await unsnooze(t.ctx, ada.principal, 'ADA-1')).line).toBe('ADA-1 is back in your Inbox');
    expect(await desk()).toEqual(['ADA-1']);
    expect((await unsnooze(t.ctx, ada.principal, 'ADA-1')).status).toBe('unchanged');
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'done' }, 'm1');
    expect((await refusal(snooze(t.ctx, ada.principal, 'ADA-1', 'Tomorrow'))).status).toBe(400);
  });

  test('through the verbs: hold with snooze, release with snooze, and the agent action as text', async () => {
    const { t, ada, desk } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'ST', title: 'Call the bank', owner: 'me' }, 'p1');
    const post = (path: string, body: unknown) => t.json(`/api/v1/items/ADA-1/${path}`, { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
    expect((await post('hold', { snooze: 'Tomorrow' })).status).toBe(200);
    expect(await desk()).toEqual([]);
    expect((await post('release', { snooze: true })).status).toBe(200);
    expect(await desk()).toEqual(['ADA-1']);
    expect((await post('hold', { snooze: 'Tomorrow', watch: true })).status).toBe(400);
  });
});

describe('something that needs the person wakes it early', () => {
  test('a question to them and a task given to them wake it; a note does not', async () => {
    const { t, ada, session, desk } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', owner: 'me' }, 'p1');
    await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
    const snoozed = async () => ((await openWork(t.ctx, ada.principal)).snoozed ?? []).map((s) => s.key);
    await snooze(t.ctx, ada.principal, 'ADA-1', 'Next week');
    await t.json('/api/v1/items/ADA-1/notes', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ text: 'Halfway there.' }) });
    expect(await snoozed()).toEqual(['ADA-1']);
    await ask(t.ctx, session, 'ADA-1', 'Which host?', 'a1', { header: 'A question', why: 'The work waits on it.', words: true });
    expect(await snoozed()).toEqual([]);
    expect(await desk()).toContain('ADA-1');
    // A step given to them wakes the work it is part of.
    await t.json('/api/v1/items/ADA-1/withdraw', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ note: 'Settled.' }) });
    await snooze(t.ctx, ada.principal, 'ADA-1', 'Next week');
    await fileStep(t.ctx, session, 'ADA-1', { title: 'Swap the disk' }, 's1');
    expect(await snoozed()).toEqual([]);
  });
});

describe('an item whose open parts all wait on their start day', () => {
  test("snoozes itself in its owner's Inbox until the earliest day, and comes back on that day or when a part starts early; unsnoozing keeps it until that day", async () => {
    const { t, ada, today } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SR', title: 'Open the shop', owner: 'me' }, 'p0');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Paint the walls', parent: 'ADA-1', labels: { start: addDays(today, 3) } }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Hang the sign', parent: 'ADA-1', labels: { start: addDays(today, 2) } }, 'p2');
    const view = async () => {
      const m = await openWork(t.ctx, ada.principal);
      return { owned: m.owned.rows.map((r) => r.key), snoozed: (m.snoozed ?? []).map((s) => [s.key, s.until.slice(0, 10), s.auto ?? false]) };
    };
    const v = await view();
    expect(v.owned).not.toContain('ADA-1');
    expect(v.snoozed).toEqual([['ADA-1', addDays(today, 2), true]]);
    // A part started early brings it back.
    await claim(t.ctx, ada.principal, 'ADA-3', undefined, 'c1');
    await move(t.ctx, ada.principal, 'ADA-3', { to: 'doing' }, 'm1');
    expect((await view()).owned).toContain('ADA-1');
    // Unsnoozed by hand, it stays on the Desk though its parts all wait again.
    await move(t.ctx, ada.principal, 'ADA-3', { to: 'done' }, 'm2');
    expect((await view()).snoozed).toEqual([['ADA-1', addDays(today, 3), true]]);
    expect((await unsnooze(t.ctx, ada.principal, 'ADA-1')).status).toBe('done');
    expect((await view()).owned).toContain('ADA-1');
    expect(dayOf()).toBe(today);
  });

  test('nobody else\'s Inbox moves: another reader sees it as before', async () => {
    const { t, ada } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'ST', title: 'Call the bank', owner: 'me' }, 'p1');
    await snooze(t.ctx, ada.principal, 'ADA-1', 'Tomorrow');
    const bob = await t.bearer('bob');
    expect(((await mine(t.ctx, bob.principal)).snoozed ?? []).length).toBe(0);
  });
});
