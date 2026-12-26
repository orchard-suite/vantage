/** Where a start stands (VAN-3211): said from the press until a builder holds the item, with its place in line, and why it could not open. */
import { describe, expect, test } from 'bun:test';
import { startingWords, type Starting } from '@vantage/layout';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { append as appendEvents } from '../sprout/store.ts';
import { createWorker } from '../worker/loop.ts';
import { findItem } from './access.ts';
import { abort } from './abort.ts';
import { itemTransaction } from './feed.ts';
import { buildersAtWork } from './fuse.ts';
import { beat } from './liveness.ts';
import { orderPass } from './order-check.ts';
import { listsFor } from './projects.ts';
import { startItem } from './start.ts';
import { startingOf } from './starting.ts';
import { append, HUB, stateById } from './store.ts';
import { claim } from './work.ts';
import { move, note, put } from './write.ts';

const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };

/** A person whose builders open on their laptop, a session of theirs there, and three tasks to start. */
const desk = world(
  async (t) => {
    const ada = await t.bearer('ada');
    const p = ada.principal;
    const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
    await listsFor(t.ctx, own.id);
    const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: SEAT.machine });
    const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
    await beat(t.ctx, session, undefined, SEAT);
    const as = { ...ada.headers, origin: new URL(t.ctx.config.PUBLIC_URL).origin };
    const text = (await t.json('/api/v1/text/read?address=sprout', { headers: as })).body['text'] as string;
    expect((await t.json('/api/v1/text/write', { method: 'POST', headers: as, body: JSON.stringify({ writes: [{ address: 'sprout', text: text.replace('own_machines: false', 'own_machines: true') }] }) })).status).toBe(200);
    expect((await t.json(`/api/v1/hosts/${SEAT.machine}`, { method: 'PUT', headers: as })).status).toBe(200);
    const task = async (title: string, key: string) => (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title, owner: 'me' }, key)).key;
    const one = await task('Cache the prices', 'g1');
    const two = await task('Show the prices', 'g2');
    const three = await task('Price the shipping', 'g3');
    return { p, session, one, two, three };
  },
  { env: { AI_API_KEY: 'sk-test', AI_BASE_URL: 'https://models.example.com/v1', AI_MODEL: 'claude-model' } },
);

/** The desk, and where each item's start stands now. */
async function pressed() {
  const t = await desk();
  const { p } = t.made;
  const at = async (key: string) => {
    const id = (await findItem(t.ctx, p, key)).item.id;
    return (await startingOf(t.ctx, t.ctx.db, p.orgId, [id])).get(id)?.starting;
  };
  const press = (key: string, nth = 1) => startItem(t.ctx, p, key, false, `press-${key}-${nth}`);
  const pass = () => orderPass(t.ctx, p.orgId);
  const chats = (key: string) => t.ctx.db.query<{ id: string; settled: boolean }>('select c.id, c.settled_at is not null as settled from sprout_conversations c join items i on i.id = c.item_id where i.key = $1 order by c.created_at', [key]);
  return { t, ...t.made, at, press, pass, chats };
}

describe('a start shows from the press until a builder holds the item (VAN-3211)', () => {
  const opening: Starting = { step: 'opening', on: SEAT.machine };
  /** The laptop is never on the line in a test, so a builder the check opened waits for it. */
  const asleep: Starting = { step: 'asleep', on: SEAT.machine };

  test('it opens on its machine before the check ran and after, a second press says so, and it is gone once claimed; a machine away is said as asleep', async () => {
    const w = await pressed();
    expect(await w.at(w.one)).toBeUndefined();
    await w.press(w.one);
    expect(await w.at(w.one)).toEqual(opening);
    expect((await w.press(w.one, 2)).line).toBe(`unchanged: ${w.one} is starting on ${SEAT.machine}`);
    await w.pass();
    expect(await w.at(w.one)).toEqual(asleep);
    expect((await w.press(w.one, 3)).line).toBe(`unchanged: ${w.one} starts when ${SEAT.machine} is awake`);
    await w.t.ctx.db.query('update sprout_hosted set away = false');
    expect(await w.at(w.one)).toEqual(opening);
    await claim(w.t.ctx, w.session, w.one, undefined, 'c1');
    expect(await w.at(w.one)).toBeUndefined();
    // Its builder's turn ends with the work open: it says it starts again, and why it stopped, never that nobody is at it.
    const { id } = (await findItem(w.t.ctx, w.p, w.one)).item;
    await itemTransaction(w.t.ctx.db, async (tx) => {
      await append(tx, { orgId: w.p.orgId, itemId: id, before: await stateById(tx, id, true), data: { type: 'released', userId: w.p.userId, how: 'rested' }, actor: HUB, key: undefined, answer: 'test', named: () => [] });
    });
    expect(startingWords((await w.at(w.one))!)).toBe(`Restarting on ${SEAT.machine}. It ended its turn before the work was done`);
  });

  test('a start whose builder fails to open says why, starts again only when its person presses Start, and a Stop on the way ends the builder for good', async () => {
    const w = await pressed();
    await w.press(w.one);
    await w.pass();
    const [first] = await w.chats(w.one);
    await appendEvents(w.t.ctx.db, first!.id, [{ kind: 'turn.ended', turn: 't1', outcome: 'failed', error: 'The laptop has no agent signed in.', model: '', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 0 }, { kind: 'state', state: 'failed' }]);
    await createWorker(w.t.ctx).drain();
    const failed: Starting = { step: 'failed', why: 'The laptop has no agent signed in' };
    expect(await w.at(w.one)).toEqual(failed);
    // News elsewhere on the order never starts it again.
    await note(w.t.ctx, w.p, w.one, 'Use the old colours.', 'n1');
    await w.pass();
    expect([await w.at(w.one), (await w.chats(w.one)).length]).toEqual([failed, 1]);
    await w.press(w.one, 2);
    expect(await w.at(w.one)).toEqual(opening);
    await w.pass();
    expect([await w.at(w.one), (await w.chats(w.one)).length]).toEqual([asleep, 2]);
    // Its person stops it before the builder came: nothing takes it up later, and the check leaves it alone.
    await abort(w.t.ctx, w.p, w.one, 'Not now.', 'stop-one');
    await w.pass();
    expect(await w.at(w.one)).toBeUndefined();
    expect((await w.chats(w.one)).map((c) => c.settled)).toEqual([true, true]);
    expect((await buildersAtWork(w.t.ctx.db, w.p.orgId)).map((x) => x.key)).toEqual([]);
    await w.press(w.one, 3);
    await w.pass();
    expect([await w.at(w.one), (await w.chats(w.one)).length]).toEqual([asleep, 3]);
  });

  test('past the builder limit each start says its place, the newest press first, and takes the room in that order', async () => {
    const w = await pressed();
    await w.t.ctx.db.query("insert into scopes (org_id, id, name, kind, facets, profile, origin) values ($1, 'shop', 'Shop', 'department', '{}', '{}', 'hub')", [w.p.orgId]);
    await w.t.ctx.db.query(`insert into steering (org_id, scope, rules, lineup, set_by) values ($1, 'shop', '{"builders": 1}', '{}', $2)`, [w.p.orgId, w.p.userId]);
    const line = (place: number): Starting => ({ step: 'line', why: 'builders', place });
    for (const k of [w.one, w.two, w.three]) {
      await w.press(k);
      // It says so from the press, before the check ran.
      expect(await w.at(k)).toEqual(k === w.one ? opening : line(1));
      await w.pass();
    }
    expect([await w.at(w.one), await w.at(w.two), await w.at(w.three)]).toEqual([asleep, line(2), line(1)]);
    await w.press(w.two, 2);
    await w.pass();
    expect([await w.at(w.two), await w.at(w.three)]).toEqual([line(1), line(2)]);
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.pass();
    expect([await w.at(w.two), await w.at(w.three)]).toEqual([asleep, line(1)]);
  });
});
