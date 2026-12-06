import { describe, expect, test } from 'bun:test';
import type { AppContext } from '../context.ts';
import { testContext, testUser } from '../testing.ts';
import { migrate } from '../db/migrate.ts';
import { connectPostgres } from '../db/postgres.ts';
import { silentLogger } from '../log.ts';
import { claimTurn, endTurnMark, line, spreadMinute, tellWaiting, type Admission } from './slots.ts';
import { createConversation, enqueue, eventsAfter, releaseLease, renewLeases, takeNext, type Owner } from './store.ts';

async function person(ctx: AppContext, subject: string): Promise<Owner> {
  const { principal } = await testUser(ctx, subject);
  return { orgId: principal.orgId, userId: principal.userId };
}

/** A conversation with one message that has waited `seconds`. */
async function waiting(ctx: AppContext, owner: Owner, seconds: number, scheduled = false): Promise<string> {
  const c = await createConversation(ctx.db, owner, '');
  const id = await enqueue(ctx.db, c.id, 'hello', undefined, scheduled);
  await ctx.db.query('update sprout_queue set created_at = now() - make_interval(secs => $2::double precision) where id = $1', [id, seconds]);
  return c.id;
}

const copy = (runner: string, over: Partial<Admission> = {}): Admission => ({ runner, leaseMs: 30_000, perPerson: 2, room: true, ...over });

describe('the line of turns', () => {
  test('lets in the person running the fewest turns first, then the longest wait, and holds a person to their number of turns', async () => {
    const ctx = await testContext();
    const ada = await person(ctx, 'ada');
    const bob = await person(ctx, 'bob');
    const a1 = await waiting(ctx, ada, 40);
    const a2 = await waiting(ctx, ada, 30);
    const a3 = await waiting(ctx, ada, 20);
    const b1 = await waiting(ctx, bob, 10);
    // Ada waited longest, so she is first. Then Bob, who runs nothing, goes ahead of her second.
    expect(await claimTurn(ctx.db, copy('a'))).toBe(a1);
    expect(await claimTurn(ctx.db, copy('a'))).toBe(b1);
    expect(await claimTurn(ctx.db, copy('a'))).toBe(a2);
    // Ada runs two turns, as many as one person may: her third waits.
    expect(await claimTurn(ctx.db, copy('a'))).toBeUndefined();
    await endTurnMark(ctx.db, a1, 'a');
    // A conversation whose turn ended and holds no message is not let in again.
    await takeNext(ctx.db, a1);
    expect(await claimTurn(ctx.db, copy('a'))).toBe(a3);
    expect(await claimTurn(ctx.db, copy('a'))).toBeUndefined();
    await ctx.db.close();
  });

  test('a person at the keyboard goes ahead of a scheduled prompt, however long that has waited', async () => {
    const ctx = await testContext();
    const ada = await person(ctx, 'ada');
    const bob = await person(ctx, 'bob');
    const nightly = await waiting(ctx, ada, 600, true);
    const typed = await waiting(ctx, bob, 1);
    // A scheduled prompt in a conversation its person also writes in is the person's turn.
    const both = await waiting(ctx, bob, 300, true);
    await enqueue(ctx.db, both, 'and this', undefined);
    expect(await claimTurn(ctx.db, copy('a', { perPerson: 5 }))).toBe(both);
    expect(await claimTurn(ctx.db, copy('a', { perPerson: 5 }))).toBe(typed);
    expect(await claimTurn(ctx.db, copy('a', { perPerson: 5 }))).toBe(nightly);
    await ctx.db.close();
  });

  test("a session warm on one copy is that copy's to let in, with or without a free slot, until its lease runs out", async () => {
    const ctx = await testContext();
    const ada = await person(ctx, 'ada');
    const c = await waiting(ctx, ada, 5);
    expect(await claimTurn(ctx.db, copy('a'))).toBe(c);
    await takeNext(ctx.db, c);
    await endTurnMark(ctx.db, c, 'a');
    // The session rests on copy a. A new message is a's to run, though a has no slot free.
    await enqueue(ctx.db, c, 'more', undefined);
    expect(await claimTurn(ctx.db, copy('b'))).toBeUndefined();
    expect(await claimTurn(ctx.db, copy('a', { room: false }))).toBe(c);
    // Copy a stops beating in the middle of the turn: the turn is free again, and b takes it.
    expect(await claimTurn(ctx.db, copy('b'))).toBeUndefined();
    await ctx.db.query("update sprout_conversations set runner_until = now() - interval '1 second' where id = $1", [c]);
    expect(await claimTurn(ctx.db, copy('b', { room: false }))).toBeUndefined();
    expect(await claimTurn(ctx.db, copy('b'))).toBe(c);
    expect(await renewLeases(ctx.db, 'a', [c], 30_000)).toEqual([c]);
    expect(await renewLeases(ctx.db, 'b', [c], 30_000)).toEqual([]);
    // Letting the session go frees the conversation for any copy.
    await releaseLease(ctx.db, c, 'b');
    expect(await claimTurn(ctx.db, copy('a'))).toBe(c);
    await ctx.db.close();
  });

  test('two copies asking at once never let in one turn more than a person may run', async () => {
    const ctx = await testContext();
    const ada = await person(ctx, 'ada');
    const ids = await Promise.all([1, 2, 3, 4].map((s) => waiting(ctx, ada, s)));
    const got = await Promise.all(['a', 'b', 'c', 'd'].map((r) => claimTurn(ctx.db, copy(r))));
    const admitted = got.filter((id) => id !== undefined);
    expect(admitted.length).toBe(2);
    expect(new Set(admitted).size).toBe(2);
    for (const id of admitted) expect(ids).toContain(id!);
    await ctx.db.close();
  });

  test('a message that waits for a slot is told once, and why; one behind its own running turn is told nothing', async () => {
    const ctx = await testContext();
    const ada = await person(ctx, 'ada');
    const bob = await person(ctx, 'bob');
    const running = await waiting(ctx, ada, 30);
    expect(await claimTurn(ctx.db, copy('a', { perPerson: 1 }))).toBe(running);
    await takeNext(ctx.db, running);
    // Behind its own running turn: the ordinary queue.
    const behind = await enqueue(ctx.db, running, 'next', undefined);
    await ctx.db.query("update sprout_queue set created_at = now() - interval '20 seconds' where id = $1", [behind]);
    const capped = await waiting(ctx, ada, 10);
    const crowded = await waiting(ctx, bob, 10);
    // Written this second (its clock a little ahead, so a slow run never ages it): too new to be told.
    const fresh = await waiting(ctx, bob, -30);
    expect(await line(ctx.db)).toMatchObject({ depth: 3 });
    expect((await line(ctx.db)).waitSeconds).toBeGreaterThanOrEqual(10);
    // The new one is left for the next look, and the caller hears that one is.
    expect(await tellWaiting(ctx.db, 1)).toEqual({ told: 2, soon: 1 });
    expect(await tellWaiting(ctx.db, 1)).toEqual({ told: 0, soon: 1 });
    const told = async (id: string) => (await eventsAfter(ctx.db, id, 0, 100)).flatMap((e) => (e.kind === 'queue.waiting' ? [e.why] : []));
    expect(await told(capped)).toEqual(['person']);
    expect(await told(crowded)).toEqual(['slots']);
    expect(await told(fresh)).toEqual([]);
    expect(await told(running)).toEqual([]);
    await ctx.db.close();
  });
});

const url = process.env['VANTAGE_TEST_DATABASE_URL'];

describe.if(Boolean(url))('the line on a real Postgres', () => {
  test('copies on many connections, all asking at once, keep the order and the number of turns a person may run', async () => {
    const base = await testContext();
    const db = connectPostgres(url!, silentLogger, { max: 16 });
    await db.exec('drop schema public cascade; create schema public;');
    await migrate(db, silentLogger);
    const ctx = { ...base, db, dbRead: db };
    const owners = await Promise.all(['ada', 'bob', 'cy', 'dee', 'eve', 'fay'].map((s) => person(ctx, s)));
    // Six people, three conversations each, every message as old as the next.
    const byPerson = new Map<string, string>();
    for (const owner of owners) for (let i = 0; i < 3; i++) byPerson.set(await waiting(ctx, owner, 10), owner.userId);
    const ask = (n: number, round: number) => Promise.all(Array.from({ length: n }, (_, i) => claimTurn(db, copy(`copy-${round}-${i}`))));
    // Six turns let in at once go to six people, never two to one while another has none.
    const first = (await ask(6, 1)).filter((id) => id !== undefined);
    expect(new Set(first.map((id) => byPerson.get(id))).size).toBe(6);
    // Twelve more asks let in only six: each person runs two, and their third waits.
    const second = (await ask(12, 2)).filter((id) => id !== undefined);
    expect(second.length).toBe(6);
    const running = await db.query<{ n: number }>('select count(*)::int as n from sprout_conversations where turn_at is not null group by user_id');
    expect(running.map((r) => r.n)).toEqual([2, 2, 2, 2, 2, 2]);
    expect(new Set([...first, ...second]).size).toBe(12);
    await db.close();
    await base.db.close();
  });
});

describe('the minute a repeating prompt runs at', () => {
  test('is the same every time for one prompt, inside its period, and spread across prompts', () => {
    expect(spreadMinute('sch_ada_nightly', 60)).toBe(spreadMinute('sch_ada_nightly', 60));
    expect(spreadMinute('sch_ada_nightly', 1)).toBe(0);
    const counts = new Array<number>(60).fill(0);
    for (let i = 0; i < 600; i++) {
      const minute = spreadMinute(`sch_${i}`, 60);
      expect(minute).toBeGreaterThanOrEqual(0);
      expect(minute).toBeLessThan(60);
      counts[minute] = (counts[minute] ?? 0) + 1;
    }
    // 600 prompts over an hour: ten a minute when even. None start together on one minute.
    expect(Math.max(...counts)).toBeLessThan(30);
    expect(counts.filter((n) => n > 0).length).toBeGreaterThan(50);
  });
});
