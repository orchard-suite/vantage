import { SHARED_HOST } from './hosts.ts';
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
  aheadQueued,
  editQueued,
  enqueue,
  eventsAfter,
  finishMessage,
  listConversations,
  ownConversation,
  type Owner,
} from './store.ts';
import { placesAsked } from './asked.ts';
import type { EventBody } from './contract.ts';
import { backfillTurnThings, keepTurnThings } from './turn-things.ts';

async function person(ctx: AppContext, subject: string): Promise<Owner> {
  const { principal } = await testUser(ctx, subject);
  return { orgId: principal.orgId, userId: principal.userId };
}

describe("a person's conversations", () => {
  test('are their own: another person finds none of them, and a missing one answers the same', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const ben = await person(ctx, 'ben');
    const c = await createConversation(ctx.db, ana, 'claude-test', SHARED_HOST);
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
    const c = await createConversation(ctx.db, ana, 'claude-test', SHARED_HOST);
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

  test('a waiting message can be edited, dropped, or sent ahead only until a turn takes it', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, '', SHARED_HOST);
    const one = await enqueue(ctx.db, c.id, 'first', { page: { href: '/w/shop', title: 'Shop' }, zone: 'Asia/Tokyo' });
    const two = await enqueue(ctx.db, c.id, 'second', undefined);
    const three = await enqueue(ctx.db, c.id, 'third', undefined);
    const now = await enqueue(ctx.db, c.id, 'now', { ahead: true });
    expect(await editQueued(ctx.db, c.id, two, 'second, better')).toBe(true);
    expect(await dropQueued(ctx.db, c.id, three)).toBe(true);
    expect(await aheadQueued(ctx.db, c.id, two)).toBe(true);
    expect(await aheadQueued(ctx.db, (await createConversation(ctx.db, ana, '', SHARED_HOST)).id, one)).toBe(false);
    expect(await ctx.db.query('select id, text, page, zone from sprout_queue where id = $1', [one])).toEqual([{ id: one, text: 'first', page: { href: '/w/shop', title: 'Shop' }, zone: 'Asia/Tokyo' }]);
    // A turn took the first: it no longer changes.
    await ctx.db.query("update sprout_queue set state = 'taken', turn = 'trn_1' where id = $1", [one]);
    expect([await editQueued(ctx.db, c.id, one, 'too late'), await dropQueued(ctx.db, c.id, one), await aheadQueued(ctx.db, c.id, one)]).toEqual([false, false, false]);
    await finishMessage(ctx.db, one);
    expect(await ctx.db.query<{ state: string }>('select state from sprout_queue where id = $1', [one])).toEqual([{ state: 'done' }]);
    expect((await eventsAfter(ctx.db, c.id, 0, 10)).map(({ seq: _s, at: _a, ...e }) => (e.kind === 'queued' ? e.kind : e))).toEqual([
      'queued',
      'queued',
      'queued',
      'queued',
      { kind: 'queue.ahead', id: now },
      { kind: 'queue.edited', id: two, text: 'second, better' },
      { kind: 'queue.dropped', id: three },
      { kind: 'queue.ahead', id: two },
    ]);
    await ctx.db.close();
  });

  test('what is written with the events is kept or dropped with them', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, '', SHARED_HOST);
    await append(ctx.db, c.id, [{ kind: 'state', state: 'working' }]);
    const failed = await append(ctx.db, c.id, [{ kind: 'titled', title: 'never' }], {
      also: async () => {
        throw new Error('no');
      },
    }).catch((e: unknown) => e);
    expect(failed).toMatchObject({ message: 'no' });
    const row = await ownConversation(ctx.db, ana, c.id);
    expect({ state: row.state, title: row.title, seq: Number(row.seq) }).toEqual({ state: 'working', title: '', seq: 1 });
    await ctx.db.close();
  });

  test('deleting one, or all, takes their events with them, and leaves the rest', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const ben = await person(ctx, 'ben');
    const mine = await Promise.all([createConversation(ctx.db, ana, '', SHARED_HOST), createConversation(ctx.db, ana, '', SHARED_HOST)]);
    const theirs = await createConversation(ctx.db, ben, '', SHARED_HOST);
    for (const [i, c] of [...mine, theirs].entries()) await append(ctx.db, c.id, [{ kind: 'titled', title: `talk ${i}` }]);
    expect(await deleteConversations(ctx.db, ben, [mine[0]!.id])).toEqual({ removed: [], hidden: [] });
    expect(await deleteConversations(ctx.db, ana, [mine[0]!.id])).toEqual({ removed: [mine[0]!.id], hidden: [] });
    expect(await deleteConversations(ctx.db, ana)).toEqual({ removed: [mine[1]!.id], hidden: [] });
    expect(await listConversations(ctx.db, ana, 10)).toEqual([]);
    expect((await listConversations(ctx.db, ben, 10)).length).toBe(1);
    const left = await ctx.db.query<{ n: number }>('select count(*)::int as n from sprout_events');
    expect(left[0]!.n).toBe(1);
    await ctx.db.close();
  });

  test('the daily clean-up deletes what is older than the admin keeps, except a conversation that is working', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const [old, working, fresh] = await Promise.all([createConversation(ctx.db, ana, '', SHARED_HOST), createConversation(ctx.db, ana, '', SHARED_HOST), createConversation(ctx.db, ana, '', SHARED_HOST)]);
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
    const c = await createConversation(ctx.db, ana, 'claude-test', SHARED_HOST);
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

  test('one kept before a source named its app is read again from its calls, and a mark holds only where a tool answered its words', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, 'claude-test', SHARED_HOST);
    const turn = (t: string): EventBody[] => [
      { kind: 'turn.started', turn: t, model: 'claude-test' },
      { kind: 'tool.started', turn: t, call: `${t}-k`, name: 'mcp__orrery__get_entity', input: { id: 'service:cart' } },
      { kind: 'tool.ended', call: `${t}-k`, output: '{"id":"service:cart","title":"Cart","fields":{"owner":"Storefront"}}', error: false },
      { kind: 'text', turn: t, block: 1, delta: 'Storefront owns it, on Mars.', marks: [{ at: 18, says: '"owner":"Storefront"' }, { at: 27, says: 'planet: Mars' }] },
      { kind: 'turn.ended', turn: t, outcome: 'done', model: 'claude-test', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 5 },
    ];
    await append(ctx.db, c.id, [...turn('t1'), ...turn('t2')]);
    await ctx.db.query(`insert into sprout_events (conversation_id, seq, body) values ($1, 11, $2::jsonb)`, [c.id, JSON.stringify({ kind: 'turn.things', turn: 't1', sources: [{ tool: 'get_entity', how: 'found', address: 'service:cart' }], links: {}, asks: [] })]);
    await ctx.db.query('update sprout_conversation_rows set seq = 11 where id = $1', [c.id]);
    expect(await backfillTurnThings(ctx)).toBe(2);
    const things = (await eventsAfter(ctx.db, c.id, 10, 10)).flatMap((e) => (e.kind === 'turn.things' ? [e] : []));
    const cart = expect.objectContaining({ how: 'read', app: 'orrery', name: 'Orrery', title: 'Cart', address: 'service:cart' });
    expect(things.map((e) => [e.turn, e.sources])).toEqual([['t1', [cart]], ['t2', [cart]]]);
    expect(things[1]!.marks).toEqual([{ says: '"owner":"Storefront"', source: 0 }]);
    await ctx.db.close();
  });

  test('are kept once when two pods migrate at the same moment', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, 'claude-test', SHARED_HOST);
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

  test('a question belongs to the first place that asked it, ordered by when turns ended, not by when their things were kept', async () => {
    const { ctx } = await bare();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, 'claude-test', SHARED_HOST);
    const ended = (turn: string) => ({ kind: 'turn.ended' as const, turn, outcome: 'done' as const, model: 'claude-test', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 5 });
    const things = (turn: string, asks: string[]) => ({ kind: 'turn.things' as const, turn, sources: [], links: Object.fromEntries(asks.map((k) => [k, { url: `/work/${k}`, kind: 'item' as const }])), asks });
    await append(ctx.db, c.id, [ended('t1'), { kind: 'sent', id: 'm2', text: 'It moved.', hub: true, news: [{ what: 'asks', key: 'SW-7', title: 'Cache the prices', question: 'q7' }, { what: 'shipped', key: 'SW-8', title: 'Count the carts' }] }, ended('t2'), things('t2', ['SW-6'])]);
    // The first turn's things are kept last, as the backfill keeps them; it is still the oldest.
    await append(ctx.db, c.id, [things('t1', ['SW-6', 'SW-7'])]);
    expect((await placesAsked(ctx.db, c.id)).map((x) => `${x.at} ${x.question ?? x.key}`)).toEqual(['t1 SW-6', 't1 SW-7', 'm2 q7', 't2 SW-6']);
    await ctx.db.close();
  });
});
