/**
 * How well a triage agent judges (VAN-3210): beside what its runs cost and
 * changed, the hub counts what only it knows about their verdicts this
 * month. What it weighed, how often it found a request against the
 * program and quoted a line, the declines it made alone, the requests it
 * reshaped, the verdicts a person overruled, and the declines whose asker
 * answered back. An overruled verdict is the signal to tune by: each is a
 * line the program has not written, or a case for the eval.
 */
import type { AppContext } from '../context.ts';
import { monthStart } from '../day.ts';
import { eventOf, keyed, runKeys } from '../models/event-keys.ts';

export interface TriageCounts {
  /** Requests its runs weighed against the program's lines. */
  readonly weighed: number;
  /** Of those, found against the program, and how many quoted the line. */
  readonly against: number;
  readonly quoted: number;
  /** Requests its runs declined alone. */
  readonly declined: number;
  /** Requests whose title or body its runs rewrote: an outside ask restated as the general problem, or inside work with a small flaw fixed. */
  readonly reshaped: number;
  /** Its verdicts a person later overruled: weighed again the other way, or declined after it said the request fits. */
  readonly overruled: number;
  /** Its declines whose asker answered back. */
  readonly answered: number;
}

export const NO_TRIAGE: TriageCounts = { weighed: 0, against: 0, quoted: 0, declined: 0, reshaped: 0, overruled: 0, answered: 0 };

/** The events of an install's runs this month, found by their keys. */
const OF_RUNS = keyed('$1', runKeys('array_agg(f.run)'), true);
const RUN_EVENTS = `${OF_RUNS} rk ${eventOf('rk', 'e')}`;
/** A later act on the same item (aliased `m`) by anyone but the agent that weighed it: a person by hand, with a key, or through their own agent. Read under a fence so it stays a lookup by item. */
const LATER = "m.item_id = e.item_id and m.position > e.position and m.actor_kind in ('person', 'token', 'agent') and m.agent_id is distinct from e.agent_id";

/** Each triage install's counts this month. */
export async function triageCounts(ctx: AppContext, orgId: string, installs: readonly string[], now = new Date()): Promise<Map<string, TriageCounts>> {
  const out = new Map<string, TriageCounts>();
  if (!installs.length) return out;
  const rows = await ctx.db.query<{ install_id: string } & TriageCounts>(
    `select f.install_id,
            (select count(*)::int from ${RUN_EVENTS} where e.type = 'aligned') as weighed,
            (select count(*)::int from ${RUN_EVENTS} where e.type = 'aligned' and e.data ->> 'verdict' = 'against') as against,
            (select count(*)::int from ${RUN_EVENTS} where e.type = 'aligned' and e.data ? 'line') as quoted,
            (select count(*)::int from ${RUN_EVENTS} where e.type = 'moved' and e.data ->> 'to' = 'declined') as declined,
            (select count(distinct e.item_id)::int from ${RUN_EVENTS} where e.type = 'changed' and (e.data ? 'bodyId' or e.data ? 'title')) as reshaped,
            (select count(*)::int from ${RUN_EVENTS} where e.type = 'aligned'
               and exists (select 1 from item_events m where ${LATER}
                 and ((m.type = 'aligned' and m.data ->> 'verdict' <> e.data ->> 'verdict') or (e.data ->> 'verdict' = 'fits' and m.type = 'moved' and m.data ->> 'to' = 'declined')) offset 0)) as overruled,
            (select count(*)::int from ${RUN_EVENTS} where e.type = 'moved' and e.data ->> 'to' = 'declined'
               and exists (select 1 from item_events m where ${LATER} and m.type = 'moved' and m.data ->> 'from' = 'declined' offset 0)) as answered
       from job_fires f where f.org_id = $1 and f.install_id = any($2::text[]) and f.at >= $3 and f.held is null group by f.install_id`,
    [orgId, installs, monthStart(now)],
  );
  for (const id of installs) {
    const r = rows.find((x) => x.install_id === id);
    out.set(id, r ? { weighed: r.weighed, against: r.against, quoted: r.quoted, declined: r.declined, reshaped: r.reshaped, overruled: r.overruled, answered: r.answered } : NO_TRIAGE);
  }
  return out;
}

/** Counts added up, for one template across every space (Admin, Jobs). */
export const sumTriage = (all: readonly TriageCounts[]): TriageCounts => all.reduce((a, b) => ({ weighed: a.weighed + b.weighed, against: a.against + b.against, quoted: a.quoted + b.quoted, declined: a.declined + b.declined, reshaped: a.reshaped + b.reshaped, overruled: a.overruled + b.overruled, answered: a.answered + b.answered }), NO_TRIAGE);

/** The counts as the lines a person reads. */
export function triageLines(t: TriageCounts): string[] {
  if (!t.weighed && !t.declined && !t.reshaped) return [];
  return [
    `Weighed ${t.weighed}: ${t.against} against the program, ${t.quoted} of them quoting a line; declined ${t.declined} alone, reshaped ${t.reshaped}`,
    `A person overruled ${t.overruled} of its verdicts; ${t.answered} of its declines were answered back`,
  ];
}
