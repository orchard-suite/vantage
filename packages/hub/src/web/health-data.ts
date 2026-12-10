/**
 * What the Health room reads beside the load view (VAN-5048 point 4): the
 * workers and their lanes, leases a worker lost, the jobs that failed with
 * their last error, and the search index's parity with the database. Each
 * is one read on a table the hub keeps already.
 */
import type { AppContext } from '../context.ts';
import { lanesOf, laneWaits } from '../worker/lanes.ts';
import { lastReconcile } from '../indexing/reconcile.ts';

export interface LaneFacts {
  readonly name: string;
  readonly kinds: readonly string[];
  readonly slots: number;
  readonly due: number;
  readonly waitSeconds: number;
}

/** A worker that holds jobs now: how many, and since when the oldest. */
export interface WorkerFacts {
  readonly id: string;
  readonly running: number;
  readonly since: Date;
}

/** The jobs of one kind that failed in the window: how many, and the newest one's error. */
export interface FailedKind {
  readonly kind: string;
  readonly n: number;
  readonly at: Date;
  readonly error: string | null;
}

export interface IndexFacts {
  readonly target: string;
  readonly parity: readonly { readonly collection: string; readonly vantage: number; readonly ledger: number; readonly held: number; readonly checkedAt: Date }[];
  readonly waiting: number;
  readonly failing: number;
  readonly last?: { readonly state: string; readonly at: Date; readonly error: string | null };
}

export interface HealthFacts {
  readonly lanes: readonly LaneFacts[];
  readonly workers: readonly WorkerFacts[];
  /** Leases taken back in the window because a worker died or hung, by the worker that lost them. */
  readonly lost: readonly { readonly worker: string; readonly n: number; readonly at: Date }[];
  readonly failed: readonly FailedKind[];
  /** Jobs that failed once and wait to try again. */
  readonly retrying: number;
  /** Undefined when the hub keeps no search index. */
  readonly index?: IndexFacts;
}

/** What `reclaimExpired` writes on a job whose worker lost its lease. */
const LOST = 'lease expired on worker %';

export async function healthFacts(ctx: AppContext, orgId: string, hours: number): Promise<HealthFacts> {
  const db = ctx.dbRead;
  const since = new Date(Date.now() - hours * 3_600_000);
  const lanes = lanesOf(ctx.config);
  const [waits, workers, lost, failed, retrying, index] = await Promise.all([
    laneWaits(db, lanes),
    db.query<{ id: string; running: number; since: Date }>("select locked_by as id, count(*)::int as running, min(locked_at) as since from jobs where state = 'running' and locked_by is not null group by 1 order by 1"),
    db.query<{ worker: string; n: number; at: Date }>("select substr(last_error, 25) as worker, count(*)::int as n, max(updated_at) as at from all_jobs where org_id = $1 and last_error like $2 and updated_at >= $3 group by 1 order by 2 desc", [orgId, LOST, since]),
    db.query<{ kind: string; n: number; at: Date; error: string | null }>(
      `select kind, count(*)::int as n, max(updated_at) as at, (array_agg(last_error order by updated_at desc))[1] as error
         from job_history where org_id = $1 and state = 'failed' and updated_at >= $2 group by kind order by 2 desc, 3 desc`,
      [orgId, since],
    ),
    db.query<{ n: number }>("select count(*)::int as n from jobs where org_id = $1 and state = 'queued' and attempts > 0 and last_error is not null", [orgId]),
    indexFacts(ctx, orgId),
  ]);
  return {
    lanes: lanes.map((l) => ({ name: l.name, kinds: l.kinds, slots: l.slots, due: waits[l.name]?.due ?? 0, waitSeconds: waits[l.name]?.waitSeconds ?? 0 })),
    workers: workers.map((w) => ({ ...w, since: new Date(w.since) })),
    lost: lost.map((l) => ({ ...l, at: new Date(l.at) })),
    failed: failed.map((f) => ({ ...f, at: new Date(f.at) })),
    retrying: retrying[0]?.n ?? 0,
    ...(index ? { index } : {}),
  };
}

async function indexFacts(ctx: AppContext, orgId: string): Promise<IndexFacts | undefined> {
  const target = ctx.config.INDEX_TARGET;
  if (!target) return undefined;
  const [parity, feed, last] = await Promise.all([
    ctx.dbRead.query<{ collection: string; vantage: number; ledger: number; held: number; checked_at: Date }>('select collection, vantage, ledger, held, checked_at from index_parity where org_id = $1 order by collection', [orgId]),
    ctx.dbRead.query<{ n: number; failing: number }>('select count(*)::int as n, count(*) filter (where attempts > 0)::int as failing from index_feed where org_id = $1', [orgId]),
    lastReconcile(ctx, orgId),
  ]);
  return {
    target,
    parity: parity.map((r) => ({ collection: r.collection, vantage: r.vantage, ledger: r.ledger, held: r.held, checkedAt: new Date(r.checked_at) })),
    waiting: feed[0]?.n ?? 0,
    failing: feed[0]?.failing ?? 0,
    ...(last ? { last: { state: last.state, at: new Date(last.at), error: last.error } } : {}),
  };
}
