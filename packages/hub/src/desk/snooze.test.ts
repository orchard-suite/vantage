/** Snooze (VAN-3141): a person takes an item off their own Desk until a time; something that needs them wakes it; an item whose open parts all wait on a day snoozes itself; a task follows the work it frees (VAN-3183). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { HttpError } from '../http.ts';
import { addDays } from '../tracking/due.ts';
import { link, put, move } from '../tracking/write.ts';
import { claim } from '../tracking/work.ts';
import { fileStep } from '../tracking/step-ask.ts';
import { mine } from '../tracking/mine.ts';
import { ask } from '../tracking/questions.ts';
import { readDesk } from './read.ts';
import { openWork } from './held.ts';
import { SNOOZE_CHOICES, choicesOf, snooze, unsnooze, untilOf } from './snooze.ts';

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop roadmap\nkind: { prefix: SR, name: Shop roadmap, base: roadmap-item, parts: [SW] }\nviews: []\n',
  'title: Tasks\nkind: { prefix: ST, name: Tasks, base: task }\nviews: []\n',
];

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

/** Ada, with a task of her own (ADA-1) and an agent's session, and Grace, who reads nothing of hers. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const grace = await t.bearer('grace');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'ST', title: 'Call the bank', owner: 'me' }, 'p1');
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'claude-code', host: 'laptop-1' });
  return { ws: ws.slug, ada, grace: grace.principal, session: { ...ada.principal, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp' as const, run: 'run-aaaa1111' } };
});

async function seeded() {
  const t = await shop();
  const { ada, grace, session } = t.made;
  const today = (await t.ctx.db.query<{ d: string }>('select hub_today() as d'))[0]!.d;
  const desk = async () => (await readDesk(t.ctx, ada.principal, (s) => s)).desk.rows.map((r) => r.key);
  const snoozed = async () => ((await openWork(t.ctx, ada.principal)).snoozed ?? []).map((s) => s.key);
  /** The clock moves past every snooze: each ends now. */
  const later = () => t.ctx.db.query("update item_snoozes set until = now() - interval '1 second'");
  return { t, ada, grace, session, today, desk, snoozed, later };
}

describe('snooze', () => {
  test('later today is hours on; tomorrow and a day are their start; next week is next Monday; a day not after today and an unknown choice are refused', () => {
    const now = Date.parse('2026-12-09T15:00:00Z'); // a Wednesday
    expect(untilOf('Later today', SNOOZE_CHOICES, now).toISOString()).toBe('2026-12-09T18:00:00.000Z');
    expect(untilOf('tomorrow', SNOOZE_CHOICES, now).toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(untilOf('Next week', SNOOZE_CHOICES, now).toISOString()).toBe('2026-12-14T00:00:00.000Z');
    expect(untilOf('2026-12-20', SNOOZE_CHOICES, now).toISOString()).toBe('2026-12-20T00:00:00.000Z');
    expect(() => untilOf('2026-12-09', SNOOZE_CHOICES, now)).toThrow('not after today');
    expect(() => untilOf('Someday', SNOOZE_CHOICES, now)).toThrow('pick Later today, Tomorrow, Next week, a day');
    // A picked time is an instant, or a minute on the hub's clock; one that passed is refused.
    expect(untilOf('2027-01-04T15:00:00.000Z', SNOOZE_CHOICES, now).toISOString()).toBe('2027-01-04T15:00:00.000Z');
    expect(untilOf('2027-01-04T09:00-06:00', SNOOZE_CHOICES, now).toISOString()).toBe('2027-01-04T15:00:00.000Z');
    expect(untilOf('2026-12-09T18:30', SNOOZE_CHOICES, now).toISOString()).toBe('2026-12-09T18:30:00.000Z');
    expect(() => untilOf('2026-12-09T14:59', SNOOZE_CHOICES, now)).toThrow('has passed');
    // A workspace's own list replaces the hub's.
    expect(choicesOf({ snooze: [{ label: 'After the release', days: 14 }] }).map((c) => c.label)).toEqual(['After the release']);
    expect(choicesOf({}).map((c) => c.label)).toEqual(['Later today', 'Tomorrow', 'Next week']);
  });

  test("a snoozed item leaves its person's Inbox and lists with no event in its history, returns on its day or by unsnooze, and moves nobody else's view", async () => {
    const { t, ada, grace, desk, snoozed, later } = await seeded();
    expect(await desk()).toEqual(['ADA-1']);
    const events = async () => (await t.ctx.db.query('select 1 from item_events')).length;
    const before = await events();
    expect((await snooze(t.ctx, ada.principal, 'ADA-1', 'Tomorrow')).status).toBe('done');
    expect([await events(), await desk(), await snoozed()]).toEqual([before, [], ['ADA-1']]);
    expect((await openWork(t.ctx, ada.principal)).owned.rows.map((r) => r.key)).toEqual([]);
    expect(((await mine(t.ctx, grace)).snoozed ?? []).length).toBe(0);
    await later();
    // It comes back as new: its row reads from when the snooze ended.
    const until = (await t.ctx.db.query<{ until: Date }>('select until from item_snoozes'))[0]!.until.toISOString();
    expect((await readDesk(t.ctx, ada.principal, (s) => s)).desk.rows.map((r) => [r.key, r.at])).toEqual([['ADA-1', until]]);
    await snooze(t.ctx, ada.principal, 'ADA-1', 'Next week');
    expect((await unsnooze(t.ctx, ada.principal, 'ADA-1')).status).toBe('done');
    expect(await desk()).toEqual(['ADA-1']);
    expect((await unsnooze(t.ctx, ada.principal, 'ADA-1')).status).toBe('unchanged');
    // Through the verbs: hold and release carry it, and it never rides with a watch.
    const post = (path: string, body: unknown) => t.json(`/api/v1/items/ADA-1/${path}`, { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
    expect((await post('hold', { snooze: 'Tomorrow' })).status).toBe(200);
    expect(await desk()).toEqual([]);
    expect((await post('release', { snooze: true })).status).toBe(200);
    expect(await desk()).toEqual(['ADA-1']);
    expect((await post('hold', { snooze: 'Tomorrow', watch: true })).status).toBe(400);
    // A closed item does not snooze.
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'done' }, 'm1');
    expect((await refusal(snooze(t.ctx, ada.principal, 'ADA-1', 'Tomorrow'))).status).toBe(400);
  });

  test('a question to the person and a task given to them wake it early; a note does not', async () => {
    const { t, ada, session, desk, snoozed } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Set up the build host', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p2');
    await claim(t.ctx, session, 'ADA-2', undefined, 'c1');
    await snooze(t.ctx, ada.principal, 'ADA-2', 'Next week');
    await t.json('/api/v1/items/ADA-2/notes', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ text: 'Halfway there.' }) });
    expect(await snoozed()).toEqual(['ADA-2']);
    await ask(t.ctx, session, 'ADA-2', 'Which host?', 'a1', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
    expect(await snoozed()).toEqual([]);
    expect(await desk()).toContain('ADA-2');
    await t.json('/api/v1/items/ADA-2/withdraw', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ note: 'Settled.' }) });
    await snooze(t.ctx, ada.principal, 'ADA-2', 'Next week');
    await fileStep(t.ctx, session, 'ADA-2', { steps: [{ title: 'Swap the disk', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, unseen: 'The disk is in the rack.', verify: 'Try what the step was for, and see it work.' }] }, 's1');
    expect(await snoozed()).toEqual([]);
  });

  test("an item whose open parts all wait on their start day snoozes itself until the earliest, and comes back when a part starts early or it is unsnoozed", async () => {
    const { t, ada, today } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SR', title: 'Open the shop', owner: 'me' }, 'p2');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Paint the walls', parent: 'ADA-2', labels: { start: addDays(today, 3) } }, 'p3');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Hang the sign', parent: 'ADA-2', labels: { start: addDays(today, 2) } }, 'p4');
    const view = async () => {
      const m = await openWork(t.ctx, ada.principal);
      return { owned: m.owned.rows.map((r) => r.key), snoozed: (m.snoozed ?? []).map((s) => [s.key, s.until?.slice(0, 10), s.auto ?? false]) };
    };
    const v = await view();
    expect(v.owned).not.toContain('ADA-2');
    expect(v.snoozed).toEqual([['ADA-2', addDays(today, 2), true]]);
    await claim(t.ctx, ada.principal, 'ADA-4', undefined, 'c1');
    await move(t.ctx, ada.principal, 'ADA-4', { to: 'doing' }, 'm1');
    expect((await view()).owned).toContain('ADA-2');
    // Unsnoozed by hand, it stays on the Desk though its parts all wait again.
    await move(t.ctx, ada.principal, 'ADA-4', { to: 'done' }, 'm2');
    expect((await view()).snoozed).toEqual([['ADA-2', addDays(today, 3), true]]);
    expect((await unsnooze(t.ctx, ada.principal, 'ADA-2')).status).toBe('done');
    expect((await view()).owned).toContain('ADA-2');
  });
  test("a task whose work is not now stays off its person's Desk, comes back the moment that work moves to now, and Unsnooze keeps it", async () => {
    const { t, ada, desk } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SR', title: 'Open the shop', owner: 'me' }, 'p2');
    await put(t.ctx, ada.principal, { kind: 'ST', title: 'Sign the lease', owner: 'me' }, 's1');
    await link(t.ctx, ada.principal, 'ADA-2', { rel: 'waits-on', target: 'ADA-3' }, 's2');
    const follows = async () => ((await openWork(t.ctx, ada.principal)).snoozed ?? []).map((s) => [s.key, s.follows?.key ?? null]);
    expect(await follows()).toEqual([['ADA-3', 'ADA-2']]);
    expect(await desk()).not.toContain('ADA-3');
    // Its plan running makes it now (VAN-3211); stopped, the plan is a draft again, and the work next.
    const sprint = (await put(t.ctx, ada.principal, { kind: `${t.made.ws}/plans`, title: 'Sprint 1' }, 'sprint')).key;
    await put(t.ctx, ada.principal, { item: 'ADA-2', plan: sprint }, 'h0');
    await move(t.ctx, ada.principal, sprint, { to: 'running' }, 'h1');
    expect(await follows()).toEqual([]);
    expect(await desk()).toContain('ADA-3');
    await move(t.ctx, ada.principal, sprint, { to: 'draft', note: 'The lease comes first.' }, 'h2');
    expect((await unsnooze(t.ctx, ada.principal, 'ADA-3')).status).toBe('done');
    expect(await follows()).toEqual([]);
    expect(await desk()).toContain('ADA-3');
  });
});
