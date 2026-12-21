/** A quiet conversation is compacted while its cache still lives (VAN-5042 point 8). */
import { afterEach, describe, expect, test } from 'bun:test';
import { bare, type TestApp } from '../testing.ts';
import { COMPACT, compactQuiet, QUIET_FROM, quietAfter } from './quiet.ts';
import { append, createConversation, eventsAfter } from './store.ts';
import { FINISHED_KEPT_HOURS, SETTLE_AFTER_DAYS, tidyConversations } from './tidy.ts';
import { put } from '../tracking/write.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const tokens = (read: number) => ({ input: 10, output: 50, cacheRead: read, cacheWrite: 0 });

async function world() {
  const t = await bare();
  opened.push(t);
  const ada = await t.bearer('ada');
  const owner = { orgId: ada.principal.orgId, userId: ada.principal.userId };
  /** A conversation whose last turn read `read` tokens and ended `ago` ms before now. */
  const quiet = async (read: number, ago: number): Promise<string> => {
    const row = await createConversation(t.ctx.db, owner, 'harbor-large');
    await append(t.ctx.db, row.id, [
      { kind: 'sent', id: 'msg_1', text: 'Where do the orders stand?' },
      { kind: 'turn.started', turn: 'trn_1', model: 'harbor-large' },
      { kind: 'turn.ended', turn: 'trn_1', outcome: 'done', model: 'harbor-large', tokens: tokens(read), costUsd: 0.1, ms: 900 },
      { kind: 'state', state: 'done' },
    ]);
    await t.ctx.db.query('update sprout_conversations set ended_at = $2 where id = $1', [row.id, new Date(Date.now() - ago)]);
    return row.id;
  };
  return { t, quiet };
}

describe('a quiet conversation', () => {
  test('is sent /compact by the hub shortly before its cache ends, once, when its last turn read enough to pay', async () => {
    const { t, quiet } = await world();
    const due = quietAfter('1h');
    expect(due).toBe(55 * 60_000);
    const ripe = await quiet(QUIET_FROM * 2, due + 60_000);
    const fresh = await quiet(QUIET_FROM * 2, due - 60_000);
    const gone = await quiet(QUIET_FROM * 2, 3_600_000 + 60_000);
    const small = await quiet(QUIET_FROM / 2, due + 60_000);
    expect(await compactQuiet(t.ctx.db, '1h')).toEqual([ripe]);
    // Asked once: a second sweep, on this copy or another, asks nothing.
    expect(await compactQuiet(t.ctx.db, '1h')).toEqual([]);
    const events = await eventsAfter(t.ctx.db, ripe, 0, 50);
    expect(events.at(-1)).toMatchObject({ kind: 'queued', text: COMPACT, hub: true });
    for (const id of [fresh, gone, small]) expect((await eventsAfter(t.ctx.db, id, 0, 50)).some((e) => e.kind === 'queued')).toBe(false);
  });

  test("whose last message was the hub's own /compact waits for its person's next", async () => {
    const { t, quiet } = await world();
    const id = await quiet(QUIET_FROM * 2, quietAfter('5m') + 5_000);
    await append(t.ctx.db, id, [
      { kind: 'sent', id: 'msg_2', text: COMPACT, hub: true },
      { kind: 'turn.ended', turn: 'trn_2', outcome: 'done', model: 'harbor-large', tokens: tokens(QUIET_FROM * 2), costUsd: 0.1, ms: 900 },
    ]);
    await t.ctx.db.query('update sprout_conversations set ended_at = $2 where id = $1', [id, new Date(Date.now() - quietAfter('5m') - 5_000)]);
    expect(await compactQuiet(t.ctx.db, '5m')).toEqual([]);
  });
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
      const row = await createConversation(db, owner, 'harbor-large', undefined, undefined, undefined, { id: item!.id, works: 'step' });
      await append(db, row.id, [{ kind: 'sent', id: 'msg_1', text: 'Shape it.' }, { kind: 'state', state: 'done' }]);
      return { id: row.id, item: item!.id };
    };
    const moved = (item: string) => db.query("update item_rows set state_since = now() + interval '1 second' where id = $1", [item]);
    const age = (id: string, hours: number) => db.query("update sprout_conversation_rows set updated_at = now() - make_interval(hours => $2), sent_at = now() - make_interval(hours => $2), created_at = now() - make_interval(hours => $2) where id = $1", [id, hours]);
    const row = async (id: string) => (await db.query<{ settled_at: Date | null; hidden_at: Date | null }>('select settled_at, hidden_at from sprout_conversation_rows where id = $1', [id]))[0];
    return { t, db, shaped, moved, age, row };
  }

  test("a step's conversation is settled once its step ends and gone a day on; a kept one stays a record; one written to after the step ended is its person's", async () => {
    const { db, shaped, moved, age, row } = await shop();
    const done = await shaped(1);
    const kept = await shaped(2);
    const again = await shaped(3);
    const open = await shaped(4);
    await db.query('update sprout_conversation_rows set kept = true where id = $1', [kept.id]);
    for (const c of [done, kept, again]) await moved(c.item);
    await append(db, again.id, [{ kind: 'sent', id: 'msg_2', text: 'Shape it again.' }]);
    await db.query("update item_rows set state_since = now() - interval '1 hour' where id = $1", [again.item]);
    const first = await tidyConversations(db);
    expect(first.settled.sort()).toEqual([done.id, kept.id].sort());
    expect(first.removed).toEqual([]);
    // Its person may still read the last answer for a day.
    expect(await tidyConversations(db)).toEqual({ settled: [], removed: [], hidden: [] });
    for (const c of [done, kept]) await age(c.id, FINISHED_KEPT_HOURS + 1);
    await db.query("update item_rows set state_since = now() where id = any($1::text[])", [[done.item, kept.item]]);
    const later = await tidyConversations(db);
    expect(later).toEqual({ settled: [], removed: [done.id], hidden: [kept.id] });
    expect(await row(done.id)).toBeUndefined();
    expect((await row(kept.id))?.hidden_at).toBeInstanceOf(Date);
    for (const c of [again, open]) expect((await row(c.id))?.settled_at).toBeNull();
  });

  test('a conversation nobody touched for a week is settled, unless it is pinned or snoozed to come back', async () => {
    const { db, shaped, age, row } = await shop();
    const quiet = await shaped(1);
    const pinned = await shaped(2);
    const snoozed = await shaped(3);
    const fresh = await shaped(4);
    for (const c of [quiet, pinned, snoozed]) await age(c.id, SETTLE_AFTER_DAYS * 24 + 1);
    await db.query('update sprout_conversation_rows set pinned_at = now() where id = $1', [pinned.id]);
    await db.query("update sprout_conversation_rows set snoozed_until = now() + interval '1 day' where id = $1", [snoozed.id]);
    expect((await tidyConversations(db)).settled).toEqual([quiet.id]);
    for (const c of [pinned, snoozed, fresh]) expect((await row(c.id))?.settled_at).toBeNull();
  });
});
