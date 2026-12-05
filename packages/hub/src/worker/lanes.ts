/**
 * Lanes (VAN-4002): a lane is a named list of job kinds with its own
 * slots, and each lane is a deployment of the same image that takes only
 * its kinds. One lane may take `*`, every kind no other lane names. With
 * no lanes set, one lane takes every kind. Connector runs are the shared
 * pool's, never a lane's. The hub reports, for each lane, how long its
 * oldest due job has waited: the number a lane scales on.
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { DEFAULT_ATTEMPTS, POOL_KIND, type Takes } from './jobs.ts';

/** Every kind a lane may name: each the hub runs, but the pool's. */
const KINDS = Object.keys(DEFAULT_ATTEMPTS).filter((k) => k !== POOL_KIND);

export const LanesSchema = z
  .array(
    z
      .object({
        name: z.string().regex(/^[a-z][a-z0-9-]{0,30}$/, 'is lowercase letters, digits, and dashes'),
        kinds: z.array(z.union([z.literal('*'), z.enum(KINDS as [string, ...string[]])])).min(1),
        /** Jobs one worker of the lane runs at once; unset, WORKER_CONCURRENCY. */
        slots: z.number().int().min(1).optional(),
      })
      .strict(),
  )
  .min(1)
  .superRefine((lanes, ctx) => {
    const names = lanes.map((l) => l.name);
    for (const n of new Set(names.filter((n, i) => names.indexOf(n) !== i))) ctx.addIssue({ code: 'custom', message: `lane ${n} is named twice` });
    const named = lanes.flatMap((l) => l.kinds.filter((k) => k !== '*'));
    for (const k of new Set(named.filter((k, i) => named.indexOf(k) !== i))) ctx.addIssue({ code: 'custom', message: `${k} is in two lanes` });
    const rest = lanes.filter((l) => l.kinds.includes('*'));
    if (rest.length > 1) ctx.addIssue({ code: 'custom', message: `only one lane takes the rest (*); ${rest.map((l) => l.name).join(' and ')} both do` });
    const left = KINDS.filter((k) => !named.includes(k));
    if (!rest.length && left.length) ctx.addIssue({ code: 'custom', message: `no lane takes ${left.join(', ')}; name them, or give one lane * for the rest` });
  });

export interface Lane {
  readonly name: string;
  readonly kinds: readonly string[];
  readonly slots: number;
}

/** The one lane a hub with no lanes set runs. */
export const ALL_LANE = 'all';

/** The hub's lanes, from WORKER_LANES, or the one lane that takes every kind. */
export function lanesOf(config: { readonly WORKER_LANES?: string | undefined; readonly WORKER_CONCURRENCY: number }): Lane[] {
  if (!config.WORKER_LANES) return [{ name: ALL_LANE, kinds: ['*'], slots: config.WORKER_CONCURRENCY }];
  return LanesSchema.parse(JSON.parse(config.WORKER_LANES)).map((l) => ({ name: l.name, kinds: l.kinds, slots: l.slots ?? config.WORKER_CONCURRENCY }));
}

/** The lane a worker serves: WORKER_LANE, or the only lane when there is one. */
export function laneOf(lanes: readonly Lane[], name: string | undefined): Lane {
  const lane = name ? lanes.find((l) => l.name === name) : lanes.length === 1 ? lanes[0] : undefined;
  if (!lane) throw new Error(name ? `WORKER_LANE ${name} is not one of WORKER_LANES (${lanes.map((l) => l.name).join(', ')})` : `WORKER_LANE names which of ${lanes.map((l) => l.name).join(', ')} this worker serves`);
  return lane;
}

/** What a lane's worker claims: its own kinds, or for the lane that takes the rest, every kind but the others' and the pool's. */
export function takesOf(lanes: readonly Lane[], lane: Lane): Takes {
  if (!lane.kinds.includes('*')) return { kinds: lane.kinds, except: false };
  return { kinds: [POOL_KIND, ...lanes.filter((l) => l !== lane).flatMap((l) => l.kinds)], except: true };
}

/** The lane a kind runs in, or undefined for the pool's kind. */
export function laneOfKind(lanes: readonly Lane[], kind: string): string | undefined {
  if (kind === POOL_KIND) return undefined;
  return (lanes.find((l) => l.kinds.includes(kind)) ?? lanes.find((l) => l.kinds.includes('*')))?.name;
}

export interface LaneWait {
  /** Jobs due that a worker could take now. */
  readonly due: number;
  /** Seconds the oldest of them has waited since it was due; 0 when none waits. */
  readonly waitSeconds: number;
}

/**
 * How long each lane's oldest due job has waited, and how many are due. A
 * job whose twin by dedupe key is running waits for it, not for a slot, so
 * it is not counted.
 */
export async function laneWaits(db: Db, lanes: readonly Lane[]): Promise<Record<string, LaneWait>> {
  const rows = await db.query<{ kind: string; due: number; oldest: number }>(
    `select q.kind, count(*)::int as due, extract(epoch from now() - min(q.run_at))::float8 as oldest from jobs q
      where q.state = 'queued' and q.run_at <= now()
        and (q.dedupe_key is null or not exists (select 1 from jobs r where r.state = 'running' and r.dedupe_key = q.dedupe_key))
      group by q.kind`,
  );
  const out: Record<string, { due: number; waitSeconds: number }> = Object.fromEntries(lanes.map((l) => [l.name, { due: 0, waitSeconds: 0 }]));
  for (const r of rows) {
    const lane = laneOfKind(lanes, r.kind);
    const w = lane ? out[lane] : undefined;
    if (!w) continue;
    w.due += r.due;
    w.waitSeconds = Math.max(w.waitSeconds, Math.round(Math.max(0, r.oldest) * 10) / 10);
  }
  return out;
}

/** What the lanes port answers: `GET /lanes` is each lane's due jobs and wait, as an autoscaler inside the cluster reads them; anything else is not here. */
export function lanesHandler(db: Db, lanes: readonly Lane[]): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method !== 'GET' || new URL(req.url).pathname !== '/lanes') return new Response('not found\n', { status: 404 });
    return Response.json({ lanes: await laneWaits(db, lanes) }, { headers: { 'cache-control': 'no-store' } });
  };
}
