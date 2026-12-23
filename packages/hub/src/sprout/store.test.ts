import { describe, expect, test } from 'bun:test';
import type { AppContext } from '../context.ts';
import { channelName } from '../db/db.ts';
import { setOrgSetting } from '../org-settings.ts';
import { bare, testUser } from '../testing.ts';
import { RETENTION_KEY, sweepConversations } from './retention.ts';
import {
  append,
  CONVERSATION_CHANNEL_PREFIX,
  createConversation,
  deleteConversations,
  dropQueued,
  dropWaiting,
  aheadQueued,
  editQueued,
  enqueue,
  eventsAfter,
  finishMessage,
  handMessage,
  holdsLease,
  keepSpent,
  LeaseLost,
  listConversations,
  ownConversation,
  setSession,
  takeNext,
  type Owner,
} from './store.ts';
import type { Spent } from './meter.ts';
import { transcriptStore } from './transcripts.ts';
import { askedLater, backfillTurnThings, keepTurnThings } from './turn-things.ts';

async function person(ctx: AppContext, subject: string): Promise<Owner> {
  const { principal } = await testUser(ctx, subject);
  return { orgId: principal.orgId, userId: principal.userId };
}

/** The conversation runs on this engine copy from now. */
async function runBy(ctx: AppContext, id: string, runner: string): Promise<void> {
  await ctx.db.query("update sprout_conversations set runner = $2, runner_until = now() + interval '30 seconds' where id = $1", [id, runner]);
}

const SPENT: Spent = { steps: 3, calls: 2, costUsd: 0.25, tokens: { input: 100, output: 40, cacheRead: 10, cacheWrite: 5 }, ms: 4000 };

describe("a person's conversations", () => {
  test('are their own: another person finds none of them, and a missing one answers the same', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const ben = await person(ctx, 'ben');
    const c = await createConversation(ctx.db, ana, 'claude-test');
    expect((await listConversations(ctx.db, ana, 10)).map((r) => r.id)).toEqual([c.id]);
    expect(await listConversations(ctx.db, ben, 10)).toEqual([]);
    const missing = await ownConversation(ctx.db, ben, c.id).catch((e: unknown) => e);
    const none = await ownConversation(ctx.db, ben, 'cnv_none').catch((e: unknown) => e);
    expect(missing).toMatchObject({ status: 404, message: 'no such conversation' });
    expect(none).toMatchObject({ status: 404, message: 'no such conversation' });
    await ctx.db.close();
  });

  test('events are numbered in order, keep the summary in step (the last of a kind in a batch holds), and tell listeners the last place after the commit', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, 'claude-test');
    const heard: string[] = [];
    const unlisten = await ctx.db.listen(channelName(CONVERSATION_CHANNEL_PREFIX, c.id), (p) => heard.push(p));
    const first = await append(ctx.db, c.id, [
      { kind: 'titled', title: 'Orders' },
      { kind: 'state', state: 'working' },
    ]);
    const second = await append(ctx.db, c.id, [
      { kind: 'state', state: 'done' },
      { kind: 'effort', effort: 'high' },
      { kind: 'model', model: 'claude-other' },
      { kind: 'state', state: 'waiting' },
    ]);
    expect([...first, ...second].map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    const row = await ownConversation(ctx.db, ana, c.id);
    expect({ ...row, seq: Number(row.seq) }).toMatchObject({ title: 'Orders', state: 'waiting', effort: 'high', model: 'claude-other', seq: 6 });
    expect((await eventsAfter(ctx.db, c.id, 3, 2)).map((e) => [e.seq, e.kind])).toEqual([
      [4, 'effort'],
      [5, 'model'],
    ]);
    await Bun.sleep(20);
    expect(heard).toEqual(['2', '6']);
    await unlisten();
    await ctx.db.close();
  });

  test('a waiting message is taken once, oldest first, by the copy that runs the conversation; it can be edited or dropped only until it is taken', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, '');
    const one = await enqueue(ctx.db, c.id, 'first', { page: { href: '/w/shop', title: 'Shop' }, zone: 'Asia/Tokyo' });
    const two = await enqueue(ctx.db, c.id, 'second', undefined);
    const three = await enqueue(ctx.db, c.id, 'third', undefined);
    expect(await editQueued(ctx.db, c.id, two, 'second, better')).toBe(true);
    expect(await dropQueued(ctx.db, c.id, three)).toBe(true);
    await runBy(ctx, c.id, 'a');
    expect(await takeNext(ctx.db, c.id, 'b')).toBeUndefined();
    const first = await takeNext(ctx.db, c.id, 'a');
    expect(first).toMatchObject({ id: one, text: 'first', page: { href: '/w/shop', title: 'Shop' }, zone: 'Asia/Tokyo', moves: 0, handed: false, spent: null });
    expect(first!.turn).toMatch(/^trn_/);
    expect(await editQueued(ctx.db, c.id, one, 'too late')).toBe(false);
    expect(await dropQueued(ctx.db, c.id, one)).toBe(false);
    // The turn ended: its message is done, and the next is taken.
    await finishMessage(ctx.db, one);
    expect(await takeNext(ctx.db, c.id, 'a')).toMatchObject({ id: two, text: 'second, better', page: null, zone: null, moves: 0 });
    await finishMessage(ctx.db, two);
    expect(await takeNext(ctx.db, c.id, 'a')).toBeUndefined();
    expect((await eventsAfter(ctx.db, c.id, 0, 10)).map((e) => e.kind)).toEqual(['queued', 'queued', 'queued', 'queue.edited', 'queue.dropped']);
    await ctx.db.close();
  });

  test('a message sent ahead is taken before the rest that wait, and one that waits can go ahead until a turn takes it', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, '');
    const one = await enqueue(ctx.db, c.id, 'first', undefined);
    const two = await enqueue(ctx.db, c.id, 'second', undefined);
    const three = await enqueue(ctx.db, c.id, 'third', undefined);
    const now = await enqueue(ctx.db, c.id, 'now', { ahead: true });
    await runBy(ctx, c.id, 'a');
    // A turn already under way is still taken up first: sending ahead never takes a turn's place.
    expect(await takeNext(ctx.db, c.id, 'a')).toMatchObject({ id: now });
    expect(await aheadQueued(ctx.db, c.id, now)).toBe(false);
    expect(await takeNext(ctx.db, c.id, 'a')).toMatchObject({ id: now, moves: 1 });
    await finishMessage(ctx.db, now);
    expect(await aheadQueued(ctx.db, c.id, three)).toBe(true);
    expect(await aheadQueued(ctx.db, (await createConversation(ctx.db, ana, '')).id, two)).toBe(false);
    for (const id of [three, one, two]) {
      expect(await takeNext(ctx.db, c.id, 'a')).toMatchObject({ id });
      await finishMessage(ctx.db, id);
    }
    expect((await eventsAfter(ctx.db, c.id, 0, 10)).map(({ seq: _s, at: _a, ...e }) => e).filter((e) => e.kind === 'queue.ahead')).toEqual([
      { kind: 'queue.ahead', id: now },
      { kind: 'queue.ahead', id: three },
    ]);
    await ctx.db.close();
  });

  test('a turn its copy left is taken before any waiting message, keeps its id, counts its moves, and brings what it spent; handed over, it says so once', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, '');
    const one = await enqueue(ctx.db, c.id, 'first', undefined);
    await enqueue(ctx.db, c.id, 'second', undefined);
    await runBy(ctx, c.id, 'a');
    const begun = (await takeNext(ctx.db, c.id, 'a'))!;
    await keepSpent(ctx.db, c.id, 'a', one, SPENT);
    // A copy that does not run the conversation keeps nothing.
    await keepSpent(ctx.db, c.id, 'b', one, { ...SPENT, steps: 99 });
    // Copy a died. Copy b has the conversation now, and takes the turn up.
    await runBy(ctx, c.id, 'b');
    expect(await takeNext(ctx.db, c.id, 'b')).toMatchObject({ id: one, text: 'first', turn: begun.turn, moves: 1, handed: false, spent: SPENT });
    // Copy b is told to stop and hands the turn over.
    await handMessage(ctx.db, one, { ...SPENT, steps: 5 });
    await runBy(ctx, c.id, 'a');
    expect(await takeNext(ctx.db, c.id, 'a')).toMatchObject({ id: one, turn: begun.turn, moves: 2, handed: true, spent: { ...SPENT, steps: 5 } });
    await runBy(ctx, c.id, 'b');
    expect(await takeNext(ctx.db, c.id, 'b')).toMatchObject({ id: one, moves: 3, handed: false });
    await ctx.db.close();
  });

  test('only the copy that runs a conversation writes to it as its runner, and what it writes with the events is kept or dropped with them', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, '');
    await runBy(ctx, c.id, 'a');
    await append(ctx.db, c.id, [{ kind: 'state', state: 'working' }], { runner: 'a' });
    expect(await append(ctx.db, c.id, [{ kind: 'state', state: 'done' }], { runner: 'b' }).catch((e: unknown) => e)).toBeInstanceOf(LeaseLost);
    const failed = await append(ctx.db, c.id, [{ kind: 'titled', title: 'never' }], {
      runner: 'a',
      also: async () => {
        throw new Error('no');
      },
    }).catch((e: unknown) => e);
    expect(failed).toMatchObject({ message: 'no' });
    const row = await ownConversation(ctx.db, ana, c.id);
    expect({ state: row.state, title: row.title, seq: Number(row.seq) }).toEqual({ state: 'working', title: '', seq: 1 });
    expect([await holdsLease(ctx.db, c.id, 'a'), await holdsLease(ctx.db, c.id, 'b')]).toEqual([true, false]);
    await setSession(ctx.db, c.id, 'ses_b', 'b');
    expect((await ownConversation(ctx.db, ana, c.id)).session_id).toBeNull();
    await setSession(ctx.db, c.id, 'ses_a', 'a');
    expect((await ownConversation(ctx.db, ana, c.id)).session_id).toBe('ses_a');
    await ctx.db.close();
  });

  test('what waits in a conversation that can run nothing more is dropped, a begun turn too, and the conversation says it failed', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, '');
    await enqueue(ctx.db, c.id, 'first', undefined);
    const two = await enqueue(ctx.db, c.id, 'second', undefined);
    await runBy(ctx, c.id, 'a');
    await takeNext(ctx.db, c.id, 'a');
    await dropWaiting(ctx.db, c.id);
    expect(await takeNext(ctx.db, c.id, 'a')).toBeUndefined();
    expect((await eventsAfter(ctx.db, c.id, 2, 10)).map(({ seq: _s, at: _a, ...e }) => e)).toEqual([{ kind: 'queue.dropped', id: two }, { kind: 'state', state: 'failed' }]);
    await ctx.db.close();
  });

  test('deleting one, or all, takes their events and Claude Code transcripts with them, and leaves the rest', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const ben = await person(ctx, 'ben');
    const store = transcriptStore(ctx.db);
    const mine = await Promise.all([createConversation(ctx.db, ana, ''), createConversation(ctx.db, ana, '')]);
    const theirs = await createConversation(ctx.db, ben, '');
    for (const [i, c] of [...mine, theirs].entries()) {
      await ctx.db.query("update sprout_conversations set session_id = $2 where id = $1", [c.id, `ses_${i}`]);
      await append(ctx.db, c.id, [{ kind: 'titled', title: `talk ${i}` }]);
      await store.append({ projectKey: 'p', sessionId: `ses_${i}` }, [{ type: 'user', uuid: `u${i}` }]);
    }
    expect(await deleteConversations(ctx.db, ben, [mine[0]!.id])).toEqual({ removed: [], hidden: [] });
    expect(await deleteConversations(ctx.db, ana, [mine[0]!.id])).toEqual({ removed: [mine[0]!.id], hidden: [] });
    expect(await store.load({ projectKey: 'p', sessionId: 'ses_0' })).toBeNull();
    expect(await store.load({ projectKey: 'p', sessionId: 'ses_1' })).not.toBeNull();
    expect(await deleteConversations(ctx.db, ana)).toEqual({ removed: [mine[1]!.id], hidden: [] });
    expect(await listConversations(ctx.db, ana, 10)).toEqual([]);
    expect((await listConversations(ctx.db, ben, 10)).length).toBe(1);
    expect(await store.load({ projectKey: 'p', sessionId: 'ses_2' })).not.toBeNull();
    const left = await ctx.db.query<{ n: number }>('select count(*)::int as n from sprout_events');
    expect(left[0]!.n).toBe(1);
    await ctx.db.close();
  });

  test('the daily clean-up deletes what is older than the admin keeps, except a conversation that is working', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const [old, working, fresh] = await Promise.all([createConversation(ctx.db, ana, ''), createConversation(ctx.db, ana, ''), createConversation(ctx.db, ana, '')]);
    await append(ctx.db, working!.id, [{ kind: 'state', state: 'working' }]);
    await ctx.db.query("update sprout_conversations set updated_at = now() - interval '40 days' where id = any($1::text[])", [[old!.id, working!.id]]);
    expect(await sweepConversations(ctx, ana.orgId)).toBe(0);
    await setOrgSetting(ctx.db, ana.orgId, RETENTION_KEY, 30);
    expect(await sweepConversations(ctx, ana.orgId)).toBe(1);
    expect((await listConversations(ctx.db, ana, 10)).map((r) => r.id).sort()).toEqual([working!.id, fresh!.id].sort());
    await ctx.db.close();
  });
});

describe('the things of a turn from before the hub kept them', () => {
  test('are kept once with the migrations, and move the conversation in nobody\'s list or clean-up', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, 'claude-test');
    await append(ctx.db, c.id, [
      { kind: 'sent', id: 'm1', text: 'Where does SW-6 stand?' },
      { kind: 'turn.started', turn: 't1', model: 'claude-test' },
      { kind: 'text', turn: 't1', block: 0, delta: 'SW-6 waits on its review.' },
      { kind: 'turn.ended', turn: 't1', outcome: 'done', model: 'claude-test', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 5 },
    ]);
    await ctx.db.query("update sprout_conversations set updated_at = now() - interval '9 days' where id = $1", [c.id]);
    const before = await ownConversation(ctx.db, ana, c.id);
    expect(await backfillTurnThings(ctx)).toBe(1);
    const after = await ownConversation(ctx.db, ana, c.id);
    expect(after.updated_at).toEqual(before.updated_at);
    expect((await eventsAfter(ctx.db, c.id, 4, 10)).map((e) => e.kind)).toEqual(['turn.things']);
    // The organization is done: a second run reads nothing and keeps nothing.
    expect(await backfillTurnThings(ctx)).toBe(0);
    expect(Number((await ownConversation(ctx.db, ana, c.id)).seq)).toBe(5);
    await ctx.db.close();
  });

  test('are kept once when two pods migrate at the same moment', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, 'claude-test');
    await append(ctx.db, c.id, [
      { kind: 'sent', id: 'm1', text: 'Where does SW-6 stand?' },
      { kind: 'turn.started', turn: 't1', model: 'claude-test' },
      { kind: 'text', turn: 't1', block: 0, delta: 'SW-6 waits on its review.' },
      { kind: 'turn.ended', turn: 't1', outcome: 'done', model: 'claude-test', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 5 },
    ]);
    const kept = await Promise.all([backfillTurnThings(ctx), backfillTurnThings(ctx)]);
    expect(kept[0]! + kept[1]!).toBe(1);
    expect((await eventsAfter(ctx.db, c.id, 4, 10)).map((e) => e.kind)).toEqual(['turn.things']);
    // The turn's own keeper, late to a turn already kept, keeps nothing and moves no place.
    expect(await keepTurnThings(ctx, { userId: ana.userId, conversationId: c.id, turn: 't1' })).toBe(false);
    expect(Number((await ownConversation(ctx.db, ana, c.id)).seq)).toBe(5);
    // The table refuses a second for any writer.
    await expect(ctx.db.query(`insert into sprout_events (conversation_id, seq, body) values ($1, 99, $2::jsonb)`, [c.id, JSON.stringify({ kind: 'turn.things', turn: 't1', sources: [], links: [], asks: [] })])).rejects.toThrow();
    await ctx.db.close();
  });

  test('a thing that waits on the person and is named again shows its card under the newest answer alone, ordered by when turns ended, not by when their things were kept', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, 'claude-test');
    const ended = (turn: string) => ({ kind: 'turn.ended' as const, turn, outcome: 'done' as const, model: 'claude-test', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 5 });
    const things = (turn: string, asks: string[]) => ({ kind: 'turn.things' as const, turn, sources: [], links: {}, asks });
    await append(ctx.db, c.id, [ended('t1'), ended('t2'), things('t2', ['SW-6']), ended('t3'), things('t3', ['SW-7'])]);
    // The first turn's things are kept last, as the backfill keeps them; it is still the oldest.
    await append(ctx.db, c.id, [things('t1', ['SW-6', 'SW-7', 'SW-8'])]);
    expect([...(await askedLater(ctx.db, c.id, 't1'))].sort()).toEqual(['SW-6', 'SW-7']);
    expect([...(await askedLater(ctx.db, c.id, 't2'))]).toEqual(['SW-7']);
    expect([...(await askedLater(ctx.db, c.id, 't3'))]).toEqual([]);
    await ctx.db.close();
  });
});

describe("Claude Code's transcripts", () => {
  test('keep each entry once however often it is sent, load in order, and list a subagent apart', async () => {
    const { ctx } = await bare();
    const store = transcriptStore(ctx.db);
    const key = { projectKey: 'p', sessionId: 'ses_1' };
    expect(await store.load(key)).toBeNull();
    await store.append(key, [
      { type: 'user', uuid: 'u1' },
      { type: 'assistant', uuid: 'a1' },
    ]);
    await store.append(key, [
      { type: 'assistant', uuid: 'a1' },
      { type: 'summary' },
      { type: 'user', uuid: 'u2' },
    ]);
    await store.append({ ...key, subpath: 'subagents/agent-1' }, [{ type: 'user', uuid: 's1' }]);
    expect(await store.load(key)).toEqual([{ type: 'user', uuid: 'u1' }, { type: 'assistant', uuid: 'a1' }, { type: 'summary' }, { type: 'user', uuid: 'u2' }]);
    expect(await store.listSubkeys!(key)).toEqual(['subagents/agent-1']);
    await store.delete!(key);
    expect(await store.load({ ...key, subpath: 'subagents/agent-1' })).toBeNull();
    await ctx.db.close();
  });
});
