import { describe, expect, test } from 'bun:test';
import { bare, endJobs, world } from '../testing.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { WORK_CHANNEL } from '../db/tell.ts';
import { lags } from '../models/model.ts';
import { MODELS } from '../models/models.ts';
import { put } from '../tracking/write.ts';
import type { Clock } from './rest.ts';
import { claim, enqueue, enqueueDraw, fail, finish, jobById, JOBS_CHANNEL, listJobs, reclaimExpired } from './jobs.ts';
import { createWorker } from './loop.ts';
import { runGc } from './gc.ts';
import { JobLog } from './jobs.ts';

const ORG = 'default';

async function ageLease(ctx: AppContext, id: string, seconds: number): Promise<void> {
  await ctx.db.query("update jobs set locked_at = now() - ($2 || ' seconds')::interval where id = $1", [id, String(seconds)]);
}

/** A blob store whose deletes wait for `release()`, so drop-files jobs block; counts how many run at once. */
function gateBlob(ctx: AppContext): { release(): void; peak(): number; started(): number } {
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (open = resolve));
  let running = 0;
  let peak = 0;
  let started = 0;
  ctx.blob.delete = async () => {
    running++;
    started++;
    peak = Math.max(peak, running);
    await gate;
    running--;
  };
  return { release: () => open(), peak: () => peak, started: () => started };
}

async function dropJobs(ctx: AppContext, n: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) ids.push((await enqueue(ctx.db, { orgId: ORG, kind: 'drop-files', payload: { keys: [`k${i}`] } }))!);
  return ids;
}

async function until(check: () => Promise<boolean> | boolean, ms = 5_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('job queue', () => {
  test('one queued job per dedupe key; a running job frees its key', async () => {
    const { ctx } = await bare();
    const job = { orgId: ORG, kind: 'overlay' as const, payload: { documentId: 'd1' }, dedupeKey: 'overlay:d1' };
    const first = await enqueue(ctx.db, job);
    expect(first).toBeDefined();
    expect(await enqueue(ctx.db, job)).toBeUndefined();
    expect((await claim(ctx.db, 'w1'))?.id).toBe(first!);
    const next = await enqueue(ctx.db, job);
    expect(next).toBeDefined();
    expect(next).not.toBe(first);
  });

  test("a save's draw is claimed before a source refresh queued ahead of it", async () => {
    const { ctx } = await bare();
    const refresh = await enqueueDraw(ctx.db, { orgId: ORG, kind: 'overlay', documentId: 'bound' });
    const save = await enqueueDraw(ctx.db, { orgId: ORG, kind: 'render', documentId: 'saved' });
    expect((await claim(ctx.db, 'w1'))?.id).toBe(save);
    expect((await claim(ctx.db, 'w1'))?.id).toBe(refresh);
  });

  test('a document has one queued draw; a save takes the place of a source refresh', async () => {
    const { ctx } = await bare();
    const refresh = await enqueueDraw(ctx.db, { orgId: ORG, kind: 'overlay', documentId: 'd1', payload: { source: 's' } });
    const save = await enqueueDraw(ctx.db, { orgId: ORG, kind: 'render', documentId: 'd1', payload: { versionId: 'v2' } });
    const again = await enqueueDraw(ctx.db, { orgId: ORG, kind: 'overlay', documentId: 'd1' });
    expect(save).toBe(refresh);
    expect(again).toBe(refresh);
    const job = (await jobById(ctx.db, refresh))!;
    expect(job.kind).toBe('render');
    expect(job.payload).toEqual({ versionId: 'v2', documentId: 'd1', head: true });
    expect(await enqueueDraw(ctx.db, { orgId: ORG, kind: 'render', documentId: 'd2' })).not.toBe(refresh);
  });

  test('a document draws on one worker at a time', async () => {
    const { ctx } = await bare();
    const first = await enqueueDraw(ctx.db, { orgId: ORG, kind: 'render', documentId: 'd1' });
    const running = (await claim(ctx.db, 'w1'))!;
    expect(running.id).toBe(first);
    const second = await enqueueDraw(ctx.db, { orgId: ORG, kind: 'render', documentId: 'd1' });
    expect(second).not.toBe(first);
    const other = await enqueueDraw(ctx.db, { orgId: ORG, kind: 'render', documentId: 'd2' });
    // The second draw of d1 waits behind the first; d2 goes ahead.
    expect((await claim(ctx.db, 'w2'))?.id).toBe(other);
    expect(await claim(ctx.db, 'w2')).toBeUndefined();
    expect(await finish(ctx.db, running, [])).toBe(true);
    expect((await claim(ctx.db, 'w2'))?.id).toBe(second);
  });

  test('a lapsed lease goes back to the queue, and the old worker can no longer finish it', async () => {
    const { ctx } = await bare();
    const id = (await enqueue(ctx.db, { orgId: ORG, kind: 'render', payload: {} }))!;
    const held = (await claim(ctx.db, 'dead-worker'))!;
    expect(await reclaimExpired(ctx.db, 60)).toEqual([]);
    await ageLease(ctx, id, 120);
    const reclaimed = await reclaimExpired(ctx.db, 60);
    expect(reclaimed.map((r) => [r.id, r.state, r.locked_by])).toEqual([[id, 'queued', 'dead-worker']]);
    const retaken = (await claim(ctx.db, 'w2'))!;
    expect(retaken.attempts).toBe(2);
    expect(await finish(ctx.db, held, [])).toBe(false);
    expect(await fail(ctx.db, held, 'late', [])).toBe('running');
    expect(await finish(ctx.db, retaken, [])).toBe(true);
    expect((await jobById(ctx.db, id))?.state).toBe('done');
  });

  test('a lapsed lease with no attempts left fails, and one with a newer copy queued is done', async () => {
    const { ctx } = await bare();
    const last = (await enqueue(ctx.db, { orgId: ORG, kind: 'publication-run', payload: {} }))!;
    await claim(ctx.db, 'dead');
    const dup = { orgId: ORG, kind: 'overlay' as const, payload: {}, dedupeKey: 'overlay:d2' };
    const old = (await enqueue(ctx.db, dup))!;
    await claim(ctx.db, 'dead');
    const newer = (await enqueue(ctx.db, dup))!;
    await ageLease(ctx, last, 600);
    await ageLease(ctx, old, 600);
    const states = Object.fromEntries((await reclaimExpired(ctx.db, 60)).map((r) => [r.id, r.state]));
    expect(states).toEqual({ [last]: 'failed', [old]: 'done' });
    expect((await jobById(ctx.db, newer))?.state).toBe('queued');
  });

  test('a run that fails while a newer copy waits ends failed, and the copy carries the retry', async () => {
    const { ctx } = await bare();
    const job = { orgId: ORG, kind: 'overlay' as const, payload: {}, dedupeKey: 'overlay:d3' };
    const old = (await enqueue(ctx.db, job))!;
    const running = (await claim(ctx.db, 'w1'))!;
    const newer = (await enqueue(ctx.db, job))!;
    expect(await fail(ctx.db, running, 'the catalog refused it', [])).toBe('failed');
    expect((await jobById(ctx.db, old))?.state).toBe('failed');
    expect((await jobById(ctx.db, newer))?.state).toBe('queued');
  });

  test('a worker runs up to its concurrency at once', async () => {
    const { ctx } = await bare({ env: { WORKER_CONCURRENCY: '3' } });
    const gate = gateBlob(ctx);
    await dropJobs(ctx, 5);
    const worker = createWorker(ctx);
    await worker.start();
    await until(() => gate.started() === 3);
    gate.release();
    await until(async () => (await ctx.db.query<{ n: string }>("select count(*)::text as n from all_jobs where kind = 'drop-files' and state = 'done'"))[0]!.n === '5');
    expect(gate.peak()).toBe(3);
    await worker.stop();
  });

  test('a job whose failure cannot be recorded leaves the worker running and the job leased', async () => {
    const { ctx } = await bare();
    const id = (await enqueue(ctx.db, { orgId: ORG, kind: 'drop-files', payload: { keys: ['k'] } }))!;
    ctx.blob.delete = async () => {
      throw new Error('store unreachable');
    };
    const real = ctx.db.query.bind(ctx.db);
    // The job fails, and the database is gone by the time the worker records it.
    ctx.db.query = (async (text: string, params?: readonly unknown[]) => {
      if (text.startsWith("update jobs set state = 'queued'")) throw Object.assign(new Error('write CONNECTION_CLOSED db:5432'), { code: 'CONNECTION_CLOSED' });
      return real(text, params);
    }) as typeof ctx.db.query;
    expect(await createWorker(ctx).tick()).toBe(true);
    expect((await jobById(ctx.db, id))!.state).toBe('running');
  });

  test('a stopping worker hands back what is still running without spending an attempt', async () => {
    const { ctx } = await bare({ env: { SHUTDOWN_GRACE_SECONDS: '0' } });
    const gate = gateBlob(ctx);
    const id = (await dropJobs(ctx, 1))[0]!;
    const worker = createWorker(ctx);
    await worker.start();
    await until(() => gate.started() === 1);
    await worker.stop();
    const row = (await jobById(ctx.db, id))!;
    expect([row.state, row.attempts, row.locked_by]).toEqual(['queued', 0, null]);
    gate.release();
  });

  test('gc prunes finished jobs older than HISTORY_DAYS and keeps queued and recent ones', async () => {
    const { ctx } = await bare({ env: { HISTORY_DAYS: '7' } });
    const old = (await enqueue(ctx.db, { orgId: ORG, kind: 'render', payload: {} }))!;
    const recent = (await enqueue(ctx.db, { orgId: ORG, kind: 'render', payload: {} }))!;
    const waiting = (await enqueue(ctx.db, { orgId: ORG, kind: 'render', payload: {}, runAt: new Date(Date.now() + 3_600_000) }))!;
    await endJobs(ctx.db, 'id = $1', [old], { ago: '8 days' });
    await endJobs(ctx.db, 'id = $1', [recent]);
    // A pod of the release before ends a job in place and queues with a schedule key, as it did; the gc moves the ended one to the history.
    const straggler = (await enqueue(ctx.db, { orgId: ORG, kind: 'render', payload: {} }))!;
    await ctx.db.query("update jobs set state = 'done', locked_by = null, updated_at = now() where id = $1", [straggler]);
    await ctx.db.query("insert into jobs (id, org_id, kind, payload, schedule_key) values ('old-pod', $1, 'gc', '{}', 'gc:old-pod')", [ORG]);
    const out = await runGc(ctx, ORG, new JobLog());
    expect(out.jobsRemoved).toBe(1);
    expect(await ctx.db.query('select id from jobs where id = $1', [straggler])).toEqual([]);
    expect((await jobById(ctx.db, straggler))?.state).toBe('done');
    expect(await jobById(ctx.db, old)).toBeUndefined();
    expect((await jobById(ctx.db, recent))?.state).toBe('done');
    expect((await jobById(ctx.db, waiting))?.state).toBe('queued');
  });

  test('a finished job leaves the queue for its history, and a commit that queues many jobs wakes the workers once', async () => {
    const { ctx } = await bare();
    const id = (await enqueue(ctx.db, { orgId: ORG, kind: 'drop-files', payload: { keys: [] } }))!;
    expect(await createWorker(ctx).tick()).toBe(true);
    expect(await ctx.db.query('select id from jobs where id = $1', [id])).toEqual([]);
    expect(await ctx.db.query('select id, state from job_history where id = $1', [id])).toEqual([{ id, state: 'done' }]);
    expect((await jobById(ctx.db, id))?.state).toBe('done');
    // The Health room's recent jobs read live and finished jobs alike, each with its log.
    expect((await listJobs(ctx.db, ORG)).find((j) => j.id === id)).toMatchObject({ state: 'done', log: [{ message: 'replaced render files removed' }] });

    const heard: string[] = [];
    const stop = await ctx.db.listen(JOBS_CHANNEL, (p) => heard.push(p));
    await ctx.db.transaction(async (tx) => {
      for (let i = 0; i < 5; i++) await enqueue(tx, { orgId: ORG, kind: 'drop-files', payload: { keys: [`k${i}`] } });
    });
    await enqueue(ctx.db, { orgId: ORG, kind: 'gc', payload: {} });
    await until(() => heard.length >= 2);
    await new Promise((r) => setTimeout(r, 100));
    expect(heard).toEqual(['due', 'due']);
    await stop();
  });

  test('a schedule key stays used after its job is done, so a minute is queued once', async () => {
    const { ctx } = await bare();
    const key = { orgId: ORG, kind: 'gc' as const, payload: {}, scheduleKey: 'gc:2026-12-05' };
    expect(await enqueue(ctx.db, key)).toBeDefined();
    expect(await createWorker(ctx).drain()).toBe(1);
    expect(await enqueue(ctx.db, key)).toBeUndefined();
  });
});

/** A clock a test moves by hand: each timer that comes due runs in order, and what it starts is waited for. */
class HandClock implements Clock {
  private timers: { at: number; fn: () => unknown; id: number }[] = [];
  private ids = 0;
  private at: number;

  constructor(at = Date.now()) {
    this.at = at;
  }

  now(): number {
    return this.at;
  }

  after(ms: number, fn: () => unknown): () => void {
    const id = ++this.ids;
    this.timers.push({ at: this.at + Math.max(0, ms), fn, id });
    return () => void (this.timers = this.timers.filter((t) => t.id !== id));
  }

  /** Moves the clock forward a second at a time, running every timer that comes due and waiting for the worker after each. */
  async advance(ms: number, idle: () => Promise<void>): Promise<void> {
    const end = this.at + ms;
    while (this.at < end) {
      const step = Math.min(end, this.at + 1_000);
      for (;;) {
        const due = this.timers.filter((t) => t.at <= step).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!due) break;
        this.timers = this.timers.filter((t) => t !== due);
        this.at = Math.max(this.at, due.at);
        await due.fn();
        await idle();
      }
      this.at = step;
    }
  }
}

/** A database that counts the statements sent through it and the notices it hears on the work channel, and loses them while `deaf` says so. */
function counted(db: Db, deaf: () => boolean = () => false): { db: Db; statements: () => number; heard: () => number; reset: () => void } {
  let n = 0;
  let heard = 0;
  const spy = (d: Db): Db =>
    new Proxy(d, {
      get: (target, key) => {
        if (key === 'query') return (text: string, params?: readonly unknown[]) => (n++, target.query(text, params));
        if (key === 'exec') return (text: string) => (n++, target.exec(text));
        if (key === 'transaction') return <T>(fn: (tx: Db) => Promise<T>) => target.transaction((tx) => fn(spy(tx)));
        if (key === 'listen')
          return (channel: string, handler: (payload: string) => void, again?: () => void) =>
            target.listen(channel, (payload) => (channel !== WORK_CHANNEL ? handler(payload) : deaf() ? undefined : (heard++, handler(payload))), again);
        return Reflect.get(target, key);
      },
    });
  return { db: spy(db), statements: () => n, heard: () => heard, reset: () => void (n = 0) };
}

const shop = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) });
  await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item }\nviews: []\n' }) });
  for (let i = 0; i < 5; i++) await put(t.ctx, ada.principal, { kind: 'PLAN', title: `Shelf ${i}` }, `shelf-${i}`);
  await t.json('/api/v1/desk', { headers: ada.headers });
  return {};
});

describe('a resting worker', () => {
  test('a worker on a hub nobody uses sends its database under one statement a second', async () => {
    const t = await shop();
    // The middle of the day in UTC: the count of what the hub holds comes once a day, at night, and is no part of rest.
    const clock = new HandClock(new Date().setUTCHours(16, 3, 0, 0));
    const db = counted(t.ctx.db);
    const read = counted(t.ctx.dbRead);
    const worker = createWorker({ ...t.ctx, db: db.db, dbRead: read.db }, { clock });
    await worker.start();
    // It starts, folds what the world wrote, builds the Desk, and runs a minute's schedule and what it queued.
    await clock.advance(120_000, () => worker.idle());
    db.reset();
    read.reset();
    // Half an hour holds each of the schedule's rounds as often as it comes, whatever minute it is now.
    await clock.advance(30 * 60_000, () => worker.idle());
    await worker.stop();
    // Under one a second across the workers of a hub that runs two.
    expect(db.statements() + read.statements()).toBeLessThan(30 * 30);
  });

  test('a change is folded within a second of its notice, and one whose notice was lost by the slow pass', async () => {
    const t = await shop();
    const clock = new HandClock();
    let deaf = false;
    const db = counted(t.ctx.db, () => deaf);
    const worker = createWorker({ ...t.ctx, db: db.db }, { clock });
    await worker.start();
    await clock.advance(5_000, () => worker.idle());
    const ada = await t.bearer('ada', { admin: true });
    const behind = async () => (await lags(t.ctx.db, MODELS)).some((l) => l.behind > 0);
    const heard = db.heard();
    await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Shelf 8' }, 'shelf-8');
    await until(() => db.heard() > heard);
    await clock.advance(1_000, () => worker.idle());
    expect(await behind()).toBe(false);

    deaf = true;
    await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Shelf 9' }, 'shelf-9');
    await clock.advance(1_000, () => worker.idle());
    expect(await behind()).toBe(true);
    await clock.advance(60_000, () => worker.idle());
    expect(await behind()).toBe(false);
    await worker.stop();
  });
});
