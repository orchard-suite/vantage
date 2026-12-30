/** A person's conversation list is kept to what they use (VAN-5087). */
import { afterEach, describe, expect, test } from 'bun:test';
import { bare, type TestApp } from '../testing.ts';
import { SHARED_HOST } from './hosts.ts';
import { append, createConversation } from './store.ts';
import { runOf } from './on-item.ts';
import { changePlace } from './list.ts';
import { FINISHED_KEPT_HOURS, tidyConversations } from './tidy.ts';
import { SETTLE_AFTER_DAYS } from './contract.ts';
import { put } from '../tracking/write.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

describe("a person's list is kept to what they use (VAN-5087)", () => {
  async function shop() {
    const t = await bare();
    opened.push(t);
    const ada = await t.bearer('ada');
    const owner = { orgId: ada.principal.orgId, userId: ada.principal.userId };
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
    const db = t.ctx.db;
    /** A conversation at rest that shaped an item, and the item. */
    const shaped = async (n: number): Promise<{ id: string; item: string }> => {
      const a = await put(t.ctx, ada.principal, { kind: 'SW', title: `Shape the till ${n}`, owner: 'me' }, `k${n}`);
      const [item] = await db.query<{ id: string }>('select id from item_rows where key = $1', [a.key]);
      const row = await createConversation(db, owner, 'harbor-large', SHARED_HOST, undefined, undefined, { id: item!.id, works: 'step' });
      await append(db, row.id, [{ kind: 'sent', id: 'msg_1', text: 'Shape it.' }, { kind: 'state', state: 'done' }]);
      return { id: row.id, item: item!.id };
    };
    /** The item leaves the step it was shaped in, or goes back to it. */
    const moved = (item: string, state = 'building') => db.query('update item_rows set state = $2, state_since = now() where id = $1', [item, state]);
    const age = (id: string, hours: number) => db.query("update sprout_conversation_rows set updated_at = now() - make_interval(hours => $2), sent_at = now() - make_interval(hours => $2), created_at = now() - make_interval(hours => $2) where id = $1", [id, hours]);
    const row = async (id: string) => (await db.query<{ settled_at: Date | null; hidden_at: Date | null; settled_why: string | null }>('select settled_at, hidden_at, settled_why from sprout_conversation_rows where id = $1', [id]))[0];
    return { t, ada, db, owner, shaped, moved, age, row };
  }

  test("a step's conversation is put away once its item leaves the step and gone a day on, a kept one stays a record, and one whose step is open or whose person took it back stays", async () => {
    const { t, db, owner, shaped, moved, age, row } = await shop();
    const done = await shaped(1);
    const kept = await shaped(2);
    const again = await shaped(3);
    const open = await shaped(4);
    const waits = await shaped(5);
    await db.query('update sprout_conversation_rows set kept = true where id = $1', [kept.id]);
    // A turn that ended, and days of quiet, say nothing about the step.
    await age(open.id, SETTLE_AFTER_DAYS * 24 + 1);
    expect(await tidyConversations(t.ctx)).toEqual({ settled: [], removed: [], hidden: [] });
    for (const c of [done, kept, again, waits]) await moved(c.item);
    await append(db, waits.id, [{ kind: 'state', state: 'waiting' }]);
    const first = await tidyConversations(t.ctx);
    expect(first.settled.sort()).toEqual([done.id, kept.id, again.id].sort());
    expect(first.removed).toEqual([]);
    expect((await row(done.id))?.settled_why).toBe('finished');
    // A message brings it back, and it is put away again once Sprout answered.
    await append(db, again.id, [{ kind: 'sent', id: 'msg_2', text: 'One more thing.' }, { kind: 'state', state: 'working' }]);
    expect((await tidyConversations(t.ctx)).settled).toEqual([]);
    await append(db, again.id, [{ kind: 'state', state: 'done' }]);
    expect((await tidyConversations(t.ctx)).settled).toEqual([again.id]);
    // Brought back by hand, it is its person's, whatever they then write.
    await changePlace(db, owner, again.id, { settled: false });
    await append(db, again.id, [{ kind: 'sent', id: 'msg_3', text: 'Keep this one.' }, { kind: 'state', state: 'done' }]);
    expect(await tidyConversations(t.ctx)).toEqual({ settled: [], removed: [], hidden: [] });
    // Its person may still read the last answer for a day, from when it was put away.
    for (const c of [done, kept]) await age(c.id, FINISHED_KEPT_HOURS + 1);
    expect((await tidyConversations(t.ctx)).removed).toEqual([]);
    await db.query("update sprout_conversation_rows set settled_at = now() - interval '2 days' where id = any($1::text[])", [[done.id, kept.id]]);
    await db.query("update item_rows set state_since = now() - interval '2 days' where id = any($1::text[])", [[done.item, kept.item]]);
    expect(await tidyConversations(t.ctx)).toEqual({ settled: [], removed: [done.id], hidden: [kept.id] });
    expect(await row(done.id)).toBeUndefined();
    expect((await row(kept.id))?.hidden_at).toBeInstanceOf(Date);
    for (const c of [again, open, waits]) expect((await row(c.id))?.settled_at).toBeNull();
  });

  test('an item sent back to its step brings the conversation the hub put away back, and one its person put away stays put away', async () => {
    const { t, db, owner, shaped, moved, row } = await shop();
    const hub = await shaped(1);
    const hand = await shaped(2);
    const step = (await db.query<{ state: string }>('select state from item_rows where id = $1', [hub.item]))[0]!.state;
    for (const c of [hub, hand]) await moved(c.item);
    await tidyConversations(t.ctx);
    await changePlace(db, owner, hand.id, { settled: true });
    for (const c of [hub, hand]) await moved(c.item, step);
    await tidyConversations(t.ctx);
    expect((await row(hub.id))?.settled_at).toBeNull();
    expect((await row(hand.id))?.settled_at).toBeInstanceOf(Date);
  });

  test("a builder's conversation is put away while its item waits or asks and stays the item's own run, and one that failed, or whose item can go on, or whose person took it back, stays in the list", async () => {
    const { t, db, owner, shaped, row } = await shop();
    const ended = (turn: string) => ({ kind: 'turn.ended' as const, turn, outcome: 'done' as const, model: 'harbor-large', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 900 });
    const built = async (n: number, state: 'done' | 'failed' = 'done') => {
      const { item } = await shaped(n);
      const c = await createConversation(db, owner, 'harbor-large', SHARED_HOST, undefined, undefined, { id: item, works: 'start' });
      await append(db, c.id, [{ kind: 'sent', id: 'msg_1', text: 'Build it.' }, ended('trn_1'), { kind: 'state', state }]);
      return { id: c.id, item };
    };
    const asks = await built(1);
    const waits = await built(2);
    const failed = await built(3, 'failed');
    const goesOn = await built(4);
    for (const c of [asks, failed]) await db.query(`update item_rows set questions = '[{"id":"q1","text":"Which till?","to":[]}]' where id = $1`, [c.item]);
    await db.query("insert into item_links (item_id, rel, target) values ($1, 'waits-on', $2)", [waits.item, goesOn.item]);
    expect((await tidyConversations(t.ctx)).settled.sort()).toEqual([asks.id, waits.id].sort());
    expect((await row(asks.id))?.settled_why).toBe('paused');
    for (const c of [failed, goesOn]) expect((await row(c.id))?.settled_at).toBeNull();
    // Off the list, it still is the item's run: a second press wakes it and starts no other.
    expect((await runOf(db, owner, asks.item))?.id).toBe(asks.id);
    // Taken back by hand it stays, until its next turn ends.
    await changePlace(db, owner, asks.id, { settled: false });
    expect((await tidyConversations(t.ctx)).settled).toEqual([]);
    await append(db, asks.id, [{ kind: 'sent', id: 'msg_2', text: 'The front one.' }, { kind: 'state', state: 'working' }]);
    expect((await tidyConversations(t.ctx)).settled).toEqual([]);
    await append(db, asks.id, [ended('trn_2'), { kind: 'state', state: 'done' }]);
    expect((await tidyConversations(t.ctx)).settled).toEqual([asks.id]);
    // A turn it begins itself, with no message, brings it back while it runs; one its person put away stays away.
    const woke = (turn: string) => [{ kind: 'turn.started' as const, turn, model: 'harbor-large' }, { kind: 'state' as const, state: 'working' as const }];
    await append(db, asks.id, woke('trn_3'));
    expect((await row(asks.id))?.settled_at).toBeNull();
    await append(db, asks.id, [ended('trn_3'), { kind: 'state', state: 'done' }]);
    expect((await tidyConversations(t.ctx)).settled).toEqual([asks.id]);
    await changePlace(db, owner, goesOn.id, { settled: true });
    await append(db, goesOn.id, [...woke('trn_4'), ended('trn_4'), { kind: 'state', state: 'done' }]);
    expect((await row(goesOn.id))?.settled_at).not.toBeNull();
    // It goes for good only once its item closed, never while the item waits, however long.
    await db.query("update sprout_conversation_rows set settled_at = now() - interval '9 days', updated_at = now() - interval '9 days' where id = any($1::text[])", [[asks.id, waits.id]]);
    expect((await tidyConversations(t.ctx)).removed).toEqual([]);
    await db.query("update item_rows set state = 'done', class = 'done', state_since = now() - interval '2 days' where id = $1", [waits.item]);
    expect((await tidyConversations(t.ctx)).removed).toEqual([waits.id]);
  });

  test("a chief of staff's conversation is settled once its day ends where its person is; one at work or waiting stays until its turn ends, and one brought back stays", async () => {
    const { t, db, owner, row } = await shop();
    await db.query("insert into person_prefs (user_id, name, value) values ($1, 'time.zone', $2)", [owner.userId, '"America/Chicago"']);
    const ofDay = async (day: string, state: 'done' | 'waiting') => {
      const c = await createConversation(db, owner, 'harbor-large', SHARED_HOST);
      await append(db, c.id, [{ kind: 'state', state }]);
      await db.query('update sprout_conversation_rows set day = $2 where id = $1', [c.id, day]);
      return c.id;
    };
    const monday = await ofDay('2026-11-23', 'done');
    const sunday = await ofDay('2026-11-22', 'waiting');
    // Ten at night on Monday in Chicago is Tuesday in UTC.
    expect((await tidyConversations(t.ctx, new Date('2026-11-24T04:00:00Z'))).settled).toEqual([]);
    const midnight = new Date('2026-11-24T06:01:00Z');
    expect((await tidyConversations(t.ctx, midnight)).settled).toEqual([monday]);
    expect((await row(monday))?.settled_why).toBe('day');
    await append(db, sunday, [{ kind: 'state', state: 'done' }]);
    expect((await tidyConversations(t.ctx, midnight)).settled).toEqual([sunday]);
    await changePlace(db, owner, monday, { settled: false });
    expect((await tidyConversations(t.ctx, new Date())).settled).toEqual([]);
  });

  test('a conversation nobody touched for days is settled as quiet, unless it is pinned or snoozed to come back, and a message or bringing it back keeps it', async () => {
    const { t, ada, db, owner, age, row } = await shop();
    const chat = async (n: number) => {
      const c = await createConversation(db, owner, 'harbor-large', SHARED_HOST);
      await append(db, c.id, [{ kind: 'sent', id: `msg_${n}`, text: 'How are sales?' }, { kind: 'state', state: 'done' }]);
      return c;
    };
    const quiet = await chat(1);
    const pinned = await chat(2);
    const snoozed = await chat(3);
    const fresh = await chat(4);
    for (const c of [quiet, pinned, snoozed]) await age(c.id, SETTLE_AFTER_DAYS * 24 + 1);
    await db.query('update sprout_conversation_rows set pinned_at = now() where id = $1', [pinned.id]);
    await db.query("update sprout_conversation_rows set snoozed_until = now() + interval '1 day' where id = $1", [snoozed.id]);
    // Work its person started from it is open, and later over: the chat is where they find it, so it stays.
    const maker = await chat(5);
    const work = await put(t.ctx, ada.principal, { kind: 'SW', title: 'Make the deck', owner: 'me' }, 'k-work');
    await db.query("insert into sprout_offers (id, conversation_id, org_id, user_id, work, state, item_id) select 'off_1', $1, $2, $3, '{}', 'started', id from item_rows where key = $4", [maker.id, owner.orgId, owner.userId, work.key]);
    await age(maker.id, SETTLE_AFTER_DAYS * 24 + 1);
    expect((await tidyConversations(t.ctx)).settled).toEqual([quiet.id]);
    await db.query("update item_rows set class = 'done', state_since = now() where key = $1", [work.key]);
    expect((await tidyConversations(t.ctx)).settled).toEqual([]);
    await db.query('update item_rows set state_since = now() - make_interval(days => $2) where key = $1', [work.key, SETTLE_AFTER_DAYS + 1]);
    expect((await tidyConversations(t.ctx)).settled).toEqual([maker.id]);
    for (const c of [pinned, snoozed, fresh]) expect((await row(c.id))?.settled_at).toBeNull();
    // Its list says the hub put it away, until a message brings it back.
    expect((await row(quiet.id))?.settled_why).toBe('quiet');
    await append(db, quiet.id, [{ kind: 'sent', id: 'msg_9', text: 'Back to this.' }]);
    expect(await row(quiet.id)).toMatchObject({ settled_at: null, settled_why: null });
    // Brought back by hand, it is not put away again on the next pass.
    await age(quiet.id, SETTLE_AFTER_DAYS * 24 + 1);
    await tidyConversations(t.ctx);
    await changePlace(db, owner, quiet.id, { settled: false });
    expect(await tidyConversations(t.ctx)).toEqual({ settled: [], removed: [], hidden: [] });
  });
});
