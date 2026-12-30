/**
 * Each job's meter (VAN-3082, ORC-0062 point 9). Every fired job runs as a
 * conversation on the shared host, and the hub counts each run from its
 * own rows: the fire, the conversation it runs as, and the turns it spent,
 * which name the run and outlive the conversation. The catalog lists each
 * run for the estate; the hub reads none of it back. Beside the runs it
 * counts the fires it held back and why, and what each install's runs
 * changed here (the changes, the ones a person undid or changed again,
 * and the proposals accepted and declined), read by the runs' ids.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { addMonths, monthKey, monthStart } from '../day.ts';
import { eventOf, keyed, runKeys } from '../models/event-keys.ts';
import { runStand } from './run-state.ts';

/** How long one organization's runs, once read, answer again before they are read anew. */
export const METER_TTL_MS = 60_000;
/** How many months a meter reads back. */
export const METER_MONTHS = 6;
/** How long after a run a person's change to what it made counts as reworking it (VAN-3216). */
export const REWORK_DAYS = 7;
/** The most of a run's last words its summary keeps. */
const SUMMARY_MAX = 2_000;

/** One run of an installed job, as the hub counts it. */
export interface JobRun {
  readonly install: string;
  /** A personal job's person, by address. */
  readonly person: string | null;
  readonly state: string;
  /** Its cost in US dollars: what its turns spent. */
  readonly cost: number | null;
  readonly at: string;
  readonly run: string | null;
  /** When its conversation started and when it last moved, once it has one. */
  readonly started: string | null;
  readonly ended: string | null;
  /** How it ended, in its agent's words: read only where it is told (runSummary). */
  readonly summary: string | null;
  /** Its page and its log at the runtime, which the hub no longer reads. */
  readonly url: string | null;
  readonly log: string | null;
  /** Why the runtime holds it back from starting; the hub holds its own fires back before they go. */
  readonly held: string | null;
  /** The template version it went at and the model its last turn ran on. */
  readonly version?: number;
  readonly model?: string;
}

/** What one install's runs did, over the months the meter reads. */
export interface InstallMeter {
  readonly runs: number;
  readonly done: number;
  readonly failed: number;
  /** Runs still going. */
  readonly open: number;
  /** Spent this month, and in each month the meter reads, oldest first. */
  readonly month: number;
  readonly months: readonly { readonly month: string; readonly spent: number; readonly runs: number }[];
  /** Runs the runtime could not price. */
  readonly unpriced: number;
  /** Spent this month by each person, for a personal job. */
  readonly people: ReadonlyMap<string, { readonly spent: number; readonly runs: number }>;
}

/** The runs of an organization, read once a minute at most. */
export interface Runs {
  readonly rows: readonly JobRun[];
  readonly error?: string;
}

const cache = new Map<string, { at: number; runs: Runs }>();

/** Forgets what was read, so the next read counts again: a test's fresh start. */
export const forgetRuns = (): void => cache.clear();

interface RunRow {
  readonly install_id: string;
  readonly person: string | null;
  readonly run: string;
  readonly at: Date;
  readonly version: number | null;
  readonly state: string | null;
  readonly queued: boolean;
  readonly started: Date | null;
  readonly moved: Date | null;
  readonly cost: number | null;
  readonly turns: number;
  readonly model: string | null;
}

/** How a run stands from its conversation: queued while its brief waits, else the conversation's state; a run whose conversation is gone ran when it spent a turn. */
function stateOf(r: RunRow): string {
  if (r.state === null) return r.turns > 0 ? 'done' : 'sent';
  return r.queued ? 'queued' : r.state;
}

/** The sent runs of installed jobs in the months the meter reads, counted from the hub's own rows. */
export async function jobRuns(ctx: AppContext, orgId: string, now = new Date()): Promise<Runs> {
  const hit = cache.get(orgId);
  if (hit && now.getTime() - hit.at < METER_TTL_MS) return hit.runs;
  const started = Date.now();
  const since = addMonths(monthStart(now), -(METER_MONTHS - 1));
  const rows = await ctx.db.query<RunRow>(
    `select f.install_id, lower(u.email) as person, f.run, f.at, f.version, c.state,
            exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state = 'queued') as queued,
            c.created_at as started, c.updated_at as moved, t.cost, coalesce(t.turns, 0) as turns, t.model
       from job_fires f
       left join users u on u.id = f.person
       left join sprout_conversation_rows c on c.job_run = f.run
       left join lateral (select sum(cost_usd)::float8 as cost, count(*)::int as turns, (array_agg(model order by created_at desc))[1] as model
                            from sprout_turn_rows t where t.org_id = f.org_id and t.run = f.run and t.model <> '') t on true
      where f.org_id = $1 and f.at >= $2 and f.sent_at is not null`,
    [orgId, since],
  );
  const out: JobRun[] = rows.map((r) => {
    const state = stateOf(r);
    const end = runEnd(state);
    return {
      install: r.install_id,
      person: r.person,
      state,
      cost: r.cost ?? 0,
      at: new Date(r.at).toISOString(),
      run: r.run,
      started: r.started ? new Date(r.started).toISOString() : null,
      ended: end && r.moved ? new Date(r.moved).toISOString() : null,
      summary: null,
      url: null,
      log: null,
      held: null,
      ...(r.version !== null ? { version: r.version } : {}),
      ...(r.model ? { model: r.model } : {}),
    };
  });
  ctx.log.info('jobs.meter.read', { orgId, rows: out.length, ms: Date.now() - started });
  const runs = { rows: out };
  cache.set(orgId, { at: now.getTime(), runs });
  return runs;
}

/** A run's last words: the last block of text its last turn wrote, which is how it says it ended. Null when it wrote none, or its conversation is gone. */
export async function runSummary(db: Db, run: string): Promise<string | null> {
  const r = await maybe<{ text: string | null }>(
    db,
    `with c as (select id from sprout_conversation_rows where job_run = $1),
          last as (select e.body->>'turn' as turn, e.body->>'block' as block from sprout_events e, c
                    where e.conversation_id = c.id and e.body->>'kind' = 'text' order by e.seq desc limit 1)
     select string_agg(e.body->>'delta', '' order by e.seq) as text from sprout_events e, c, last
      where e.conversation_id = c.id and e.body->>'kind' = 'text' and e.body->>'turn' = last.turn and e.body->>'block' = last.block`,
    [run],
  );
  const text = r?.text?.trim();
  return text ? text.slice(-SUMMARY_MAX) : null;
}

/** What one install's runs spent since a moment: the part of its budget's window it used. */
export const spentSince = (rows: readonly JobRun[], install: string, since: Date): number => rows.reduce((sum, r) => (r.install === install && new Date(r.at) >= since ? sum + (r.cost ?? 0) : sum), 0);

/** How a run ended, by its state in the catalog: done, failed, withdrawn, or undefined while it goes on. */
export function runEnd(state: string): 'done' | 'failed' | 'withdrawn' | undefined {
  const s = runStand(state);
  return s === 'done' || s === 'withdrawn' ? s : s === 'failed' || s === 'refused' ? 'failed' : undefined;
}

/** Folds the runs into one meter per install. */
export function metersOf(rows: readonly JobRun[], now = new Date()): Map<string, InstallMeter> {
  const thisMonth = monthKey(now);
  const months = Array.from({ length: METER_MONTHS }, (_, n) => monthKey(addMonths(monthStart(now), n - (METER_MONTHS - 1))));
  const out = new Map<string, { runs: number; done: number; failed: number; open: number; month: number; unpriced: number; byMonth: Map<string, { spent: number; runs: number }>; people: Map<string, { spent: number; runs: number }> }>();
  for (const r of rows) {
    const m = out.get(r.install) ?? { runs: 0, done: 0, failed: 0, open: 0, month: 0, unpriced: 0, byMonth: new Map(months.map((k) => [k, { spent: 0, runs: 0 }])), people: new Map() };
    out.set(r.install, m);
    m.runs++;
    const end = runEnd(r.state);
    if (end === 'done') m.done++;
    else if (end === 'failed') m.failed++;
    else if (!end) m.open++;
    if (r.cost === null) m.unpriced++;
    const k = monthKey(r.at);
    const slot = m.byMonth.get(k);
    if (slot) {
      slot.runs++;
      slot.spent += r.cost ?? 0;
    }
    if (k === thisMonth) {
      m.month += r.cost ?? 0;
      if (r.person) {
        const p = m.people.get(r.person) ?? { spent: 0, runs: 0 };
        p.spent += r.cost ?? 0;
        p.runs++;
        m.people.set(r.person, p);
      }
    }
  }
  return new Map([...out].map(([id, m]) => [id, { runs: m.runs, done: m.done, failed: m.failed, open: m.open, month: m.month, unpriced: m.unpriced, people: m.people, months: [...m.byMonth].map(([month, x]) => ({ month, spent: x.spent, runs: x.runs })) }]));
}

/** What an install's runs did here, and the fires it held back, this month. */
export interface HubCounts {
  readonly fired: number;
  readonly held: number;
  /** Why fires held back this month, by reason, most first. */
  readonly holds: readonly { readonly why: string; readonly n: number }[];
  readonly refused: number;
  /** Why the runtime refused fires this month, by its answer, most first. */
  readonly refusals: readonly { readonly why: string; readonly n: number }[];
  readonly changes: number;
  readonly undone: number;
  readonly accepted: number;
  readonly declined: number;
  /** Stale items its runs said still hold (VAN-3111), and how many of those a person sent back to be shaped before anyone approved them again. */
  readonly verdicts: number;
  readonly overturned: number;
  /** Its changes a person changed again within REWORK_DAYS. */
  readonly reworked: number;
  /** Its runs a reviewer graded (VAN-3216), and their mean grade, 0 to 1; null while none is. */
  readonly graded: number;
  readonly grade: number | null;
  /** Each person's last run that went out, newest first, with what it did for them on their Desk (VAN-5022): counts only, never what it moved. */
  readonly people: readonly PersonRun[];
}

/** A person's last run of a personal job, counted from the acts it left. */
export interface PersonRun {
  readonly address: string;
  readonly at: string;
  readonly moved: number;
  readonly made: number;
  readonly undone: number;
  readonly dismissed: number;
}

/** The events of an install's runs this month, found by their keys. */
const OF_RUNS = keyed('$1', runKeys('array_agg(f.run)'), true);

/** A person's own move (aliased `m`, by hand or with their own token) that sends an item of kind `k` back to a state an approval leaves. Read under a fence (`offset 0`), so a check of an item's later events stays a lookup by item. */
const SENT_BACK = "m.type = 'moved' and m.actor_kind in ('person', 'token') and exists (select 1 from jsonb_array_elements(k.definition -> 'moves') sm where sm ->> 'from' = m.data ->> 'to' and coalesce((sm ->> 'approval')::boolean, false))";

/** The hub's own counts for each of these installs, this month. */
export async function hubCounts(ctx: AppContext, orgId: string, installs: readonly string[], now = new Date()): Promise<Map<string, HubCounts>> {
  const out = new Map<string, HubCounts>();
  if (!installs.length) return out;
  const since = monthStart(now);
  const fires = await ctx.db.query<{ install_id: string; fired: number; held: number; refused: number }>(
    "select install_id, count(*) filter (where held is null)::int as fired, count(*) filter (where held is not null)::int as held, count(*) filter (where refused is not null)::int as refused from job_fires where org_id = $1 and install_id = any($2::text[]) and at >= $3 group by install_id",
    [orgId, installs, since],
  );
  const holds = await ctx.db.query<{ install_id: string; held: string; n: number }>('select install_id, held, count(*)::int as n from job_fires where org_id = $1 and install_id = any($2::text[]) and at >= $3 and held is not null group by install_id, held order by n desc', [orgId, installs, since]);
  const refusals = await ctx.db.query<{ install_id: string; refused: string; n: number }>('select install_id, refused, count(*)::int as n from job_fires where org_id = $1 and install_id = any($2::text[]) and at >= $3 and refused is not null group by install_id, refused order by n desc, max(at) desc', [orgId, installs, since]);
  const work = await ctx.db.query<{ install_id: string; changes: number; undone: number; accepted: number; declined: number; verdicts: number; overturned: number; reworked: number }>(
    `select f.install_id,
            (select count(*)::int from ${OF_RUNS} rk) as changes,
            (select count(*)::int from ${OF_RUNS} rk ${eventOf('rk', 'e')}
              where exists (select 1 from item_events m where m.item_id = e.item_id and m.position > e.position and m.actor_kind in ('person', 'token') and m.type in ('changed', 'moved') and m.at <= e.at + make_interval(days => ${REWORK_DAYS}) offset 0)) as reworked,
            (select count(*)::int from undone_events u where u.org_id = $1 and u.run = any(array_agg(f.run))) as undone,
            (select count(distinct e.item_id)::int from ${OF_RUNS} rk ${eventOf('rk', 'e')} join items i on i.id = e.item_id where e.type = 'created' and i.state = 'accepted') as accepted,
            (select count(distinct e.item_id)::int from ${OF_RUNS} rk ${eventOf('rk', 'e')} join items i on i.id = e.item_id where e.type = 'created' and i.state = 'declined') as declined,
            (select count(*)::int from ${OF_RUNS} rk ${eventOf('rk', 'e')} where e.type = 'rechecked') as verdicts,
            (select count(*)::int from ${OF_RUNS} rk ${eventOf('rk', 'e')} join item_rows i on i.id = e.item_id join item_kinds k on k.id = i.kind_id
              where e.type = 'rechecked'
                and exists (select 1 from item_events m where m.item_id = e.item_id and m.position > e.position and ${SENT_BACK}
                  and not exists (select 1 from item_events a where a.item_id = e.item_id and a.type = 'moved' and a.position > e.position and a.position < m.position and a.data ? 'pin' offset 0) offset 0)) as overturned
       from job_fires f where f.org_id = $1 and f.install_id = any($2::text[]) and f.at >= $3 and f.held is null group by f.install_id`,
    [orgId, installs, since],
  );
  const people = await ctx.db.query<{ install_id: string; address: string; at: Date; moved: number; made: number; undone: number; dismissed: number }>(
    `with last as (select distinct on (f.install_id, f.person) f.install_id, f.person, f.run, f.at from job_fires f
                    where f.org_id = $1 and f.install_id = any($2::text[]) and f.person is not null and f.held is null and f.refused is null
                    order by f.install_id, f.person, f.at desc)
     select l.install_id, coalesce(u.email, l.person) as address, l.at,
            count(a.id) filter (where a.kind in ('moved', 'dropped'))::int as moved, count(a.id) filter (where a.kind = 'made')::int as made,
            count(a.undone_at)::int as undone, count(a.dismissed_at)::int as dismissed
       from last l left join users u on u.id = l.person left join job_acts a on a.org_id = $1 and a.run = l.run
      group by l.install_id, u.email, l.person, l.at order by l.at desc`,
    [orgId, installs],
  );
  const grades = await ctx.db.query<{ install_id: string; graded: number; grade: number | null }>('select install_id, count(*)::int as graded, avg(score)::float8 as grade from job_grades where org_id = $1 and install_id = any($2::text[]) and at >= $3 group by install_id', [orgId, installs, since]);
  for (const id of installs) {
    const f = fires.find((x) => x.install_id === id);
    const w = work.find((x) => x.install_id === id);
    const g = grades.find((x) => x.install_id === id);
    out.set(id, { fired: f?.fired ?? 0, held: f?.held ?? 0, refused: f?.refused ?? 0, refusals: refusals.filter((r) => r.install_id === id).map((r) => ({ why: r.refused, n: r.n })), holds: holds.filter((h) => h.install_id === id).map((h) => ({ why: h.held, n: h.n })), changes: w?.changes ?? 0, undone: w?.undone ?? 0, accepted: w?.accepted ?? 0, declined: w?.declined ?? 0, verdicts: w?.verdicts ?? 0, overturned: w?.overturned ?? 0, reworked: w?.reworked ?? 0, graded: g?.graded ?? 0, grade: g?.grade ?? null, people: people.filter((x) => x.install_id === id).map((x) => ({ address: x.address, at: new Date(x.at).toISOString(), moved: x.moved, made: x.made, undone: x.undone, dismissed: x.dismissed })) });
  }
  return out;
}
