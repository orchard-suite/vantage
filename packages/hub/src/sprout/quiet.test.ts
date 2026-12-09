/** A quiet conversation is compacted while its cache still lives (VAN-5042 point 8). */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { COMPACT, compactQuiet, QUIET_FROM, quietAfter } from './quiet.ts';
import { append, createConversation, eventsAfter } from './store.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const tokens = (read: number) => ({ input: 10, output: 50, cacheRead: read, cacheWrite: 0 });

async function world() {
  const t = await testApp();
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
