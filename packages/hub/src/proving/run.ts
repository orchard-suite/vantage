/**
 * Running one of the hub's own passes in a proving space now, rather than
 * waiting for its hour: the same job the clock or an event queues, taken by
 * the same workers, with its outcome and its log read back.
 */
import type { AppContext } from '../context.ts';
import { dayOf } from '../day.ts';
import { badRequest } from '../http.ts';
import { enqueue, jobById, type JobKind, type NewJob } from '../worker/jobs.ts';

/** How long a run is waited on, and how often it is looked at. */
const WAIT_MS = 60_000;
const LOOK_MS = 250;

/** The passes a check may run, and what each is handed. Every one reads and writes the space alone. */
const PASSES: Readonly<Record<string, Record<string, unknown> | (() => Record<string, unknown>)>> = {
  'due-notices': () => ({ day: dayOf() }),
  insights: { by: 'net' },
  'go-pass': { net: true },
  routines: {},
  'job-pass': {},
  'job-stale': {},
  'job-released': {},
  'job-intake': {},
  'job-showcase': {},
  'job-after': {},
  'job-send': {},
  'job-ends': {},
  forecast: {},
  'target-notice': {},
  'desk-quiet': {},
  'held-mail': {},
  'follow-up': {},
  'step-look': { when: 'net' },
  'steering-lift': {},
  gc: {},
  purge: {},
};
export const PASS_NAMES: readonly string[] = [...Object.keys(PASSES), 'review'].sort();

export interface Ran {
  readonly pass: string;
  readonly state: 'done' | 'failed' | 'running';
  readonly log: readonly string[];
}

/** Queues each run a pass takes: one, or for the nightly review one a space. */
async function runsOf(ctx: AppContext, orgId: string, pass: string): Promise<NewJob[]> {
  if (pass === 'review') return (await ctx.db.query<{ id: string }>('select id from workspaces where org_id = $1 and disabled_at is null', [orgId])).map((w) => ({ orgId, kind: 'review', payload: { workspaceId: w.id } }));
  const given = PASSES[pass];
  if (!given) throw badRequest(`no pass ${pass}; a check runs ${PASS_NAMES.join(', ')}`);
  return [{ orgId, kind: pass as JobKind, payload: typeof given === 'function' ? given() : given }];
}

/** Runs a pass in the space and waits for its end, up to a minute. */
export async function runPass(ctx: AppContext, orgId: string, pass: string, waitMs = WAIT_MS): Promise<Ran> {
  const ids = (await Promise.all((await runsOf(ctx, orgId, pass)).map((j) => enqueue(ctx.db, j)))).filter((id) => id !== undefined);
  const until = Date.now() + waitMs;
  for (;;) {
    const jobs = await Promise.all(ids.map((id) => jobById(ctx.db, id)));
    const ended = jobs.every((j) => j?.state === 'done' || j?.state === 'failed');
    if (ended || Date.now() >= until) {
      const log = jobs.flatMap((j) => [...(j?.log ?? []).map((l) => `${l.level}: ${l.message}`), ...(j?.last_error ? [`error: ${j.last_error}`] : [])]);
      return { pass, state: !ended ? 'running' : jobs.some((j) => j?.state === 'failed') ? 'failed' : 'done', log };
    }
    await new Promise((r) => setTimeout(r, LOOK_MS));
  }
}
