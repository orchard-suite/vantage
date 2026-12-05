import { describe, expect, test } from 'bun:test';
import type { AppContext } from '../context.ts';
import { channelName } from '../db/db.ts';
import { setOrgSetting } from '../org-settings.ts';
import { testContext, testUser } from '../testing.ts';
import { RETENTION_KEY, sweepConversations } from './retention.ts';
import {
  append,
  CONVERSATION_CHANNEL_PREFIX,
  createConversation,
  deleteConversations,
  dropQueued,
  editQueued,
  enqueue,
  eventsAfter,
  listConversations,
  ownConversation,
  releaseLease,
  renewLeases,
  setSession,
  takeLease,
  takeNext,
  unattended,
  type Owner,
} from './store.ts';
import { transcriptStore } from './transcripts.ts';

async function person(ctx: AppContext, subject: string): Promise<Owner> {
  const { principal } = await testUser(ctx, subject);
  return { orgId: principal.orgId, userId: principal.userId };
}

describe("a person's conversations", () => {
  test('are their own: another person finds none of them, and a missing one answers the same', async () => {
    const ctx = await testContext();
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
    const ctx = await testContext();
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
      { kind: 'mode', mode: 'plan' },
      { kind: 'model', model: 'claude-other' },
      { kind: 'state', state: 'waiting' },
    ]);
    expect([...first, ...second].map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    const row = await ownConversation(ctx.db, ana, c.id);
    expect({ ...row, seq: Number(row.seq) }).toMatchObject({ title: 'Orders', state: 'waiting', mode: 'plan', model: 'claude-other', seq: 6 });
    expect((await eventsAfter(ctx.db, c.id, 3, 2)).map((e) => [e.seq, e.kind])).toEqual([
      [4, 'mode'],
      [5, 'model'],
    ]);
    await Bun.sleep(20);
    expect(heard).toEqual(['2', '6']);
    await unlisten();
    await ctx.db.close();
  });

  test('a waiting message is taken once, oldest first; it can be edited or dropped only until it is taken', async () => {
    const ctx = await testContext();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, '');
    const one = await enqueue(ctx.db, c.id, 'first', { href: '/w/shop', title: 'Shop' });
    const two = await enqueue(ctx.db, c.id, 'second', undefined);
    const three = await enqueue(ctx.db, c.id, 'third', undefined);
    expect(await editQueued(ctx.db, c.id, two, 'second, better')).toBe(true);
    expect(await dropQueued(ctx.db, c.id, three)).toBe(true);
    expect(await takeNext(ctx.db, c.id)).toEqual({ id: one, text: 'first', page: { href: '/w/shop', title: 'Shop' } });
    expect(await editQueued(ctx.db, c.id, one, 'too late')).toBe(false);
    expect(await dropQueued(ctx.db, c.id, one)).toBe(false);
    expect(await takeNext(ctx.db, c.id)).toEqual({ id: two, text: 'second, better', page: null });
    expect(await takeNext(ctx.db, c.id)).toBeUndefined();
    expect((await eventsAfter(ctx.db, c.id, 0, 10)).map((e) => e.kind)).toEqual(['queued', 'queued', 'queued', 'queue.edited', 'queue.dropped']);
    await ctx.db.close();
  });

  test('one copy runs a conversation at a time; a lease it stops renewing passes to another, and a waiting message with no runner is found', async () => {
    const ctx = await testContext();
    const ana = await person(ctx, 'ana');
    const c = await createConversation(ctx.db, ana, '');
    expect(await takeLease(ctx.db, c.id, 'a', 30_000)).toBe(true);
    expect(await takeLease(ctx.db, c.id, 'b', 30_000)).toBe(false);
    expect(await takeLease(ctx.db, c.id, 'a', 30_000)).toBe(true);
    expect(await renewLeases(ctx.db, 'a', [c.id, 'cnv_gone'], 30_000)).toEqual(['cnv_gone']);
    await enqueue(ctx.db, c.id, 'hello', undefined);
    expect(await unattended(ctx.db, 10)).toEqual([]);
    await ctx.db.query("update sprout_conversations set runner_until = now() - interval '1 second' where id = $1", [c.id]);
    expect(await unattended(ctx.db, 10)).toEqual([c.id]);
    expect(await takeLease(ctx.db, c.id, 'b', 30_000)).toBe(true);
    expect(await renewLeases(ctx.db, 'a', [c.id], 30_000)).toEqual([c.id]);
    await releaseLease(ctx.db, c.id, 'a');
    expect(await takeLease(ctx.db, c.id, 'a', 30_000)).toBe(false);
    await releaseLease(ctx.db, c.id, 'b');
    expect(await takeLease(ctx.db, c.id, 'a', 30_000)).toBe(true);
    await ctx.db.close();
  });

  test('deleting one, or all, takes their events and Claude Code transcripts with them, and leaves the rest', async () => {
    const ctx = await testContext();
    const ana = await person(ctx, 'ana');
    const ben = await person(ctx, 'ben');
    const store = transcriptStore(ctx.db);
    const mine = await Promise.all([createConversation(ctx.db, ana, ''), createConversation(ctx.db, ana, '')]);
    const theirs = await createConversation(ctx.db, ben, '');
    for (const [i, c] of [...mine, theirs].entries()) {
      await setSession(ctx.db, c.id, `ses_${i}`);
      await append(ctx.db, c.id, [{ kind: 'titled', title: `talk ${i}` }]);
      await store.append({ projectKey: 'p', sessionId: `ses_${i}` }, [{ type: 'user', uuid: `u${i}` }]);
    }
    expect(await deleteConversations(ctx.db, ben, [mine[0]!.id])).toBe(0);
    expect(await deleteConversations(ctx.db, ana, [mine[0]!.id])).toBe(1);
    expect(await store.load({ projectKey: 'p', sessionId: 'ses_0' })).toBeNull();
    expect(await store.load({ projectKey: 'p', sessionId: 'ses_1' })).not.toBeNull();
    expect(await deleteConversations(ctx.db, ana)).toBe(1);
    expect(await listConversations(ctx.db, ana, 10)).toEqual([]);
    expect((await listConversations(ctx.db, ben, 10)).length).toBe(1);
    expect(await store.load({ projectKey: 'p', sessionId: 'ses_2' })).not.toBeNull();
    const left = await ctx.db.query<{ n: number }>('select count(*)::int as n from sprout_events');
    expect(left[0]!.n).toBe(1);
    await ctx.db.close();
  });

  test('the daily clean-up deletes what is older than the admin keeps, except a conversation that is working', async () => {
    const ctx = await testContext();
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

describe("Claude Code's transcripts", () => {
  test('keep each entry once however often it is sent, load in order, and list a subagent apart', async () => {
    const ctx = await testContext();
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
