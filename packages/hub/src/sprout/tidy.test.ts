/** A person's conversation list is kept to what they use (VAN-5087). */
import { afterEach, describe, expect, test } from 'bun:test';
import { bare, type TestApp } from '../testing.ts';
import { SHARED_HOST } from './hosts.ts';
import { append, createConversation } from './store.ts';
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
    const moved = (item: string) => db.query("update item_rows set state_since = now() + interval '1 second' where id = $1", [item]);
    const age = (id: string, hours: number) => db.query("update sprout_conversation_rows set updated_at = now() - make_interval(hours => $2), sent_at = now() - make_interval(hours => $2), created_at = now() - make_interval(hours => $2) where id = $1", [id, hours]);
    const row = async (id: string) => (await db.query<{ settled_at: Date | null; hidden_at: Date | null; settled_why: string | null }>('select settled_at, hidden_at, settled_why from sprout_conversation_rows where id = $1', [id]))[0];
    return { t, db, owner, shaped, moved, age, row };
  }

  test("a step's conversation is settled once its step ends and gone a day on; a kept one stays a record; one written to after the step ended is its person's", async () => {
    const { t, db, shaped, moved, age, row } = await shop();
    const done = await shaped(1);
    const kept = await shaped(2);
    const again = await shaped(3);
    const open = await shaped(4);
    await db.query('update sprout_conversation_rows set kept = true where id = $1', [kept.id]);
    for (const c of [done, kept, again]) await moved(c.item);
    await append(db, again.id, [{ kind: 'sent', id: 'msg_2', text: 'Shape it again.' }]);
    await db.query("update item_rows set state_since = now() - interval '1 hour' where id = $1", [again.item]);
    const first = await tidyConversations(t.ctx);
    expect(first.settled.sort()).toEqual([done.id, kept.id].sort());
    expect(first.removed).toEqual([]);
    expect((await row(done.id))?.settled_why).toBe('finished');
    // Its person may still read the last answer for a day.
    expect(await tidyConversations(t.ctx)).toEqual({ settled: [], removed: [], hidden: [] });
    for (const c of [done, kept]) await age(c.id, FINISHED_KEPT_HOURS + 1);
    await db.query("update item_rows set state_since = now() where id = any($1::text[])", [[done.item, kept.item]]);
    const later = await tidyConversations(t.ctx);
    expect(later).toEqual({ settled: [], removed: [done.id], hidden: [kept.id] });
    expect(await row(done.id)).toBeUndefined();
    expect((await row(kept.id))?.hidden_at).toBeInstanceOf(Date);
    for (const c of [again, open]) expect((await row(c.id))?.settled_at).toBeNull();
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
    const { t, db, owner, shaped, age, row } = await shop();
    const quiet = await shaped(1);
    const pinned = await shaped(2);
    const snoozed = await shaped(3);
    const fresh = await shaped(4);
    for (const c of [quiet, pinned, snoozed]) await age(c.id, SETTLE_AFTER_DAYS * 24 + 1);
    // Their items have not moved since the conversations began, so only the quiet rule applies.
    await db.query("update item_rows set state_since = now() - interval '30 days' where id = any($1::text[])", [[quiet.item, pinned.item, snoozed.item]]);
    await db.query('update sprout_conversation_rows set pinned_at = now() where id = $1', [pinned.id]);
    await db.query("update sprout_conversation_rows set snoozed_until = now() + interval '1 day' where id = $1", [snoozed.id]);
    expect((await tidyConversations(t.ctx)).settled).toEqual([quiet.id]);
    for (const c of [pinned, snoozed, fresh]) expect((await row(c.id))?.settled_at).toBeNull();
    // Its list says the hub put it away, until a message brings it back.
    expect((await row(quiet.id))?.settled_why).toBe('quiet');
    await append(db, quiet.id, [{ kind: 'sent', id: 'msg_3', text: 'Back to this.' }]);
    expect(await row(quiet.id)).toMatchObject({ settled_at: null, settled_why: null });
    // Brought back by hand, it is not put away again on the next pass.
    await age(quiet.id, SETTLE_AFTER_DAYS * 24 + 1);
    await tidyConversations(t.ctx);
    await changePlace(db, owner, quiet.id, { settled: false });
    expect(await tidyConversations(t.ctx)).toEqual({ settled: [], removed: [], hidden: [] });
  });
});
