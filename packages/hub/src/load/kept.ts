/**
 * The hub's copy of what the Health room shows for each window (VAN-3123
 * point 2): the load view, the workers' facts beside it, when the ledger
 * began counting statements, and the hour of work each reader opens on.
 * The worker works it out again once it is a minute old while someone
 * looks, and every ten minutes for an organization that opened it in the
 * last thirty days, so the room, the load answer, and the Control room
 * read one row, after a quiet weekend too. A reader marks the copy
 * wanted; the budgets are read at each look, so a change to them shows
 * at once. A copy the worker stopped keeping is worked out by its reader.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { WORK_CHANNEL } from '../db/tell.ts';
import { healthFacts, type HealthFacts, type IndexFacts } from '../web/health-data.ts';
import { pickBar, timeBars } from '../web/admin-load.ts';
import { checksOf } from './check-families.ts';
import { countedSince, fullestHour, loadFlame, type Flame, type FlameBy } from './flame.ts';
import { loadView, WINDOWS, type LoadView, type Window } from './view.ts';
import { loadHistory } from './view-days.ts';

/** A window someone read in the last ten minutes is worked out again once its copy is a minute old. */
export const FRESH_MS = 60_000;
const LOOKING_MS = 10 * 60_000;
/** Every window of an organization that read one in the last thirty days is worked out again every ten minutes. */
const WARM_MS = 10 * 60_000;
const WARM_DAYS = 30;
/** A copy older than this is one the worker stopped keeping: its reader works it out. */
const STALE_MS = 30 * 60_000;
/** How many copies one pass works out. */
const PER_PASS = 6;

export interface LoadCopy {
  readonly view: LoadView;
  readonly facts: HealthFacts;
  /** When the ledger began counting work down to the statement; Infinity before it did. */
  readonly since: number;
  /** The hours of work, by database time, that the room and the load answer open on. */
  readonly flames: readonly Flame[];
}

/** What JSON keeps of a value: a Date, a Map, or a Set in the view or a flame fails the build here. */
type Json<T> = T extends Date | ReadonlyMap<unknown, unknown> | ReadonlySet<unknown> ? never : T extends readonly (infer U)[] ? readonly Json<U>[] : T extends object ? { readonly [K in keyof T]: Json<T[K]> } : T;
const plain = <T>(t: T & Json<T>): T => t;

/** The facts as JSON keeps them: their times as strings. */
type Wire<T> = T extends Date ? string : T extends readonly (infer U)[] ? readonly Wire<U>[] : T extends object ? { readonly [K in keyof T]: Wire<T[K]> } : T;
interface Kept {
  readonly view: LoadView;
  readonly facts: Wire<HealthFacts>;
  readonly since: number | null;
  readonly flames: readonly Flame[];
  /** The budgets the checks were judged against, as they were written. */
  readonly budgets: string;
}

const factsOf = ({ index, ...f }: Wire<HealthFacts>): HealthFacts => ({
  ...f,
  workers: f.workers.map((w) => ({ ...w, since: new Date(w.since) })),
  lost: f.lost.map((l) => ({ ...l, at: new Date(l.at) })),
  failed: f.failed.map((x) => ({ ...x, at: new Date(x.at) })),
  ...(index ? { index: indexOf(index) } : {}),
});
const indexOf = ({ last, ...i }: Wire<IndexFacts>): IndexFacts => ({ ...i, parity: i.parity.map((p) => ({ ...p, checkedAt: new Date(p.checkedAt) })), ...(last ? { last: { ...last, at: new Date(last.at) } } : {}) });

/** Works a window out from the ledger and the jobs, as the worker keeps it. */
async function build(ctx: AppContext, orgId: string, hours: Window): Promise<LoadCopy> {
  const [view, facts, since] = await Promise.all([loadView(ctx, orgId, hours), healthFacts(ctx, orgId, hours), countedSince(ctx)]);
  const bar = pickBar(timeBars(view, ctx.config.TIME_ZONE), undefined, since);
  const fullest = fullestHour(view, since) ?? hourNow();
  const opens = [{ hour: bar.hour, span: bar.span }, ...(bar.hour === fullest && bar.span === 1 ? [] : [{ hour: fullest, span: 1 }])];
  const flames = await Promise.all(opens.map((o) => loadFlame(ctx, view, 'db', o.hour, o.span)));
  return { view, facts, since, flames };
}

const hourNow = (): string => new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString();

/** Works a window out and keeps it; `wanted` when a reader asked for it. */
async function keep(ctx: AppContext, orgId: string, hours: Window, wanted: boolean): Promise<LoadCopy> {
  const c = await build(ctx, orgId, hours);
  const kept: Kept = { view: plain(c.view), facts: c.facts as unknown as Wire<HealthFacts>, since: Number.isFinite(c.since) ? c.since : null, flames: plain(c.flames), budgets: JSON.stringify(c.view.budgets) };
  await ctx.db.query(
    `insert into load_copies (org_id, hours, copy, built_at, wanted_at) values ($1, $2, $3, now(), case when $4 then now() end)
       on conflict (org_id, hours) do update set copy = excluded.copy, built_at = now(), taken_until = null, wanted_at = coalesce(excluded.wanted_at, load_copies.wanted_at)`,
    [orgId, hours, JSON.stringify(kept), wanted],
  );
  return c;
}

/** What the Health room shows for a window, from its copy; the budgets as they stand now. */
export async function loadCopy(ctx: AppContext, orgId: string, hours: Window): Promise<LoadCopy> {
  const [row, marked] = await Promise.all([
    maybe<{ copy: Kept | null; age: number }>(ctx.dbRead, 'select copy, (extract(epoch from now() - built_at) * 1000)::float8 as age from load_copies where org_id = $1 and hours = $2', [orgId, hours]),
    ctx.db.query<{ stale: boolean }>(
      `update load_copies set wanted_at = now() where org_id = $1 and hours = $2 and (wanted_at is null or wanted_at < now() - interval '30 seconds') returning built_at < now() - make_interval(secs => $3) as stale`,
      [orgId, hours, FRESH_MS / 1000],
    ),
  ]);
  if (!row?.copy || row.age > STALE_MS) return keep(ctx, orgId, hours, true);
  // The worker's pass rests until a copy is wanted or its time comes.
  if (marked[0]?.stale) ctx.db.tell(WORK_CHANNEL, 'health');
  const k = row.copy;
  const budgets = await ctx.load.budgets.load(orgId);
  const view = JSON.stringify(budgets) === k.budgets ? k.view : { ...k.view, budgets, checks: checksOf({ ...k.view, budgets }, await loadHistory(ctx)) };
  return { view, facts: factsOf(k.facts), since: k.since ?? Infinity, flames: k.flames };
}

/** One hour (or day) of work split down to the statement: from the copy when it holds it. */
export async function flameOf(ctx: AppContext, c: LoadCopy, by: FlameBy, hour: string, span = 1): Promise<Flame> {
  return c.flames.find((f) => f.by === by && f.hour === hour && f.span === span) ?? loadFlame(ctx, c.view, by, hour, span);
}

/** The hour a reading opens on when none is asked for. */
export const openingHour = (c: LoadCopy): string => fullestHour(c.view, c.since) ?? hourNow();

/** One pass: the copies due, worked out again; answers how many. */
export async function refreshLoadCopies(ctx: AppContext): Promise<number> {
  const warm = `(select distinct org_id from load_copies where wanted_at > now() - make_interval(days => ${WARM_DAYS}))`;
  // An organization that stopped reading takes its copies with it; one that reads keeps every window.
  await ctx.db.query(`delete from load_copies where org_id not in ${warm}`);
  await ctx.db.query(`insert into load_copies (org_id, hours, copy, built_at) select w.org_id, h, null::json, 'epoch'::timestamptz from ${warm} w, unnest($1::int[]) h on conflict do nothing`, [WINDOWS]);
  const due = await ctx.db.query<{ org_id: string; hours: Window }>(
    `update load_copies c set taken_until = now() + interval '2 minutes'
       from (select org_id, hours from load_copies
              where (taken_until is null or taken_until < now())
                and ((wanted_at > now() - make_interval(secs => $1) and built_at < now() - make_interval(secs => $2)) or built_at < now() - make_interval(secs => $3))
              order by wanted_at desc nulls last, built_at
              limit $4 for update skip locked) d
      where c.org_id = d.org_id and c.hours = d.hours
      returning c.org_id, c.hours`,
    [LOOKING_MS / 1000, FRESH_MS / 1000, WARM_MS / 1000, PER_PASS],
  );
  const log = ctx.log.child({ task: 'load.copy' });
  for (const r of due) {
    try {
      await keep(ctx, r.org_id, r.hours, false);
    } catch (err) {
      log.warn('load.copy.failed', { orgId: r.org_id, hours: r.hours, error: (err as Error).message });
    }
  }
  if (due.length) log.info('load.copy.built', { copies: due.length });
  return due.length;
}

/** How long until the pass is next due with no notice, in milliseconds: a copy someone reads is a minute old, any copy is ten minutes old, or a copy a worker took and never kept comes free. */
export async function loadCopyDue(ctx: AppContext): Promise<number | undefined> {
  const free = '(taken_until is null or taken_until < now())';
  const row = await ctx.db.query<{ wait: number | null }>(
    `select (extract(epoch from least(
       (select min(built_at) from load_copies where wanted_at > now() - make_interval(secs => $1) and ${free}) + make_interval(secs => $2),
       (select min(built_at) from load_copies where ${free}) + make_interval(secs => $3),
       (select min(taken_until) from load_copies where taken_until > now())) - now()) * 1000)::float8 as wait`,
    [LOOKING_MS / 1000, FRESH_MS / 1000, WARM_MS / 1000],
  );
  return row[0]?.wait ?? undefined;
}
