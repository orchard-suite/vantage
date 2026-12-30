/**
 * How each job Vantage ships does here (VAN-3216): for each of its runs in
 * the window, what people did to its work (undone, declined, overturned,
 * changed again within REWORK_DAYS) and the grade a reviewer gave it,
 * split by the version it ran, its model, whether its install gave it
 * guidance, and its space; and how its installs churned. Counts only: no
 * measure quotes a run.
 */
import type { AppContext } from '../context.ts';
import { eventOf, keyed, runKeys } from '../models/event-keys.ts';
import { REWORK_DAYS } from './meter.ts';
import { shippedJobs } from './shipped.ts';

/** How many days the measures read back. */
export const MEASURE_DAYS = 30;

/** What one run's work met, as counts. */
interface RunMeasure {
  readonly template: string;
  readonly version: number | null;
  readonly model: string | null;
  readonly guided: boolean;
  readonly space: string;
  readonly changes: number;
  readonly undone: number;
  readonly reworked: number;
  readonly declined: number;
  readonly overturned: number;
  readonly score: number | null;
}

/** The measures of a set of runs. */
export interface Measures {
  readonly runs: number;
  readonly changes: number;
  readonly undone: number;
  readonly reworked: number;
  readonly declined: number;
  readonly overturned: number;
  readonly graded: number;
  /** The mean grade, 0 to 1, of the runs graded; null while none is. */
  readonly grade: number | null;
}

/** One job's measures here: all its runs, each split, and its installs' churn. */
export interface JobMeasures extends Measures {
  readonly template: string;
  readonly by: { readonly version: Readonly<Record<string, Measures>>; readonly model: Readonly<Record<string, Measures>>; readonly guidance: Readonly<Record<string, Measures>>; readonly space: Readonly<Record<string, Measures>> };
  readonly churn: { readonly installed: number; readonly removed: number; readonly changed: number; readonly switched: number; readonly live: number };
}

function sum(rows: readonly RunMeasure[]): Measures {
  const graded = rows.filter((r) => r.score !== null);
  const add = (k: 'changes' | 'undone' | 'reworked' | 'declined' | 'overturned'): number => rows.reduce((n, r) => n + r[k], 0);
  return { runs: rows.length, changes: add('changes'), undone: add('undone'), reworked: add('reworked'), declined: add('declined'), overturned: add('overturned'), graded: graded.length, grade: graded.length ? graded.reduce((n, r) => n + r.score!, 0) / graded.length : null };
}

function split(rows: readonly RunMeasure[], key: (r: RunMeasure) => string): Record<string, Measures> {
  const groups = new Map<string, RunMeasure[]>();
  for (const r of rows) groups.set(key(r), [...(groups.get(key(r)) ?? []), r]);
  return Object.fromEntries([...groups].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sum(v)]));
}

/** A person's own move that sends an item back to a state an approval leaves, as the meter counts an overturned verdict. */
const SENT_BACK = "m.type = 'moved' and m.actor_kind in ('person', 'token') and exists (select 1 from jsonb_array_elements(k.definition -> 'moves') sm where sm ->> 'from' = m.data ->> 'to' and coalesce((sm ->> 'approval')::boolean, false))";

/** The measures of each job Vantage ships that ran here in the window, or of the one named. */
export async function jobMeasures(ctx: AppContext, orgId: string, template?: string, now = new Date()): Promise<JobMeasures[]> {
  const names = template ? [template] : [...shippedJobs().keys()];
  const since = new Date(now.getTime() - MEASURE_DAYS * 86_400_000);
  const rows = await ctx.db.query<RunMeasure>(
    `select i.template, f.version, coalesce(t.model, f.event -> 'data' ->> 'model') as model, coalesce(f.event -> 'data' ->> 'guidance', '') <> '' as guided, w.slug as space,
            w2.changes, w2.undone, w2.reworked, w2.declined, w2.overturned, g.score::float8 as score
       from job_fires f join job_installs i on i.id = f.install_id join workspaces w on w.id = i.workspace_id
       left join lateral (select model from sprout_turn_rows t where t.org_id = f.org_id and t.run = f.run and t.model <> '' order by created_at desc limit 1) t on true
       left join job_grades g on g.run = f.run
       cross join lateral (
         select count(*)::int as changes,
                count(*) filter (where exists (select 1 from undone_events u where u.event_id = e.id))::int as undone,
                count(*) filter (where exists (select 1 from item_events m where m.item_id = e.item_id and m.position > e.position and m.actor_kind in ('person', 'token')
                                   and m.type in ('changed', 'moved') and m.at <= e.at + make_interval(days => ${REWORK_DAYS}) offset 0))::int as reworked,
                count(distinct e.item_id) filter (where e.type = 'created' and ir.state = 'declined')::int as declined,
                count(*) filter (where e.type = 'rechecked' and exists (select 1 from item_events m where m.item_id = e.item_id and m.position > e.position and ${SENT_BACK} offset 0))::int as overturned
           from ${keyed('f.org_id', runKeys('array[f.run]'), true)} rk ${eventOf('rk', 'e')} join item_rows ir on ir.id = e.item_id join item_kinds k on k.id = ir.kind_id) w2
      where f.org_id = $1 and i.template = any($2::text[]) and f.sent_at is not null and f.at >= $3`,
    [orgId, names, since],
  );
  const churn = await ctx.db.query<{ template: string; type: string; on: boolean | null; n: number }>(
    `select i.template, e.type, (e.data ->> 'on')::boolean as on, count(*)::int as n from job_install_events e join job_installs i on i.id = e.install_id
      where e.org_id = $1 and i.template = any($2::text[]) and e.at >= $3 group by i.template, e.type, (e.data ->> 'on')::boolean`,
    [orgId, names, since],
  );
  const live = await ctx.db.query<{ template: string; n: number }>('select template, count(*)::int as n from job_installs where org_id = $1 and template = any($2::text[]) and removed_at is null group by template', [orgId, names]);
  return names
    .map((name) => {
      const of = rows.filter((r) => r.template === name);
      const c = churn.filter((x) => x.template === name);
      const n = (type: string): number => c.filter((x) => x.type === type).reduce((a, x) => a + x.n, 0);
      return {
        template: name,
        ...sum(of),
        by: { version: split(of, (r) => (r.version === null ? 'unknown' : String(r.version))), model: split(of, (r) => r.model ?? 'unknown'), guidance: split(of, (r) => (r.guided ? 'guided' : 'unguided')), space: split(of, (r) => r.space) },
        churn: { installed: n('installed'), removed: n('removed'), changed: n('changed') + n('valued') + n('named'), switched: c.filter((x) => x.type === 'switched' && x.on === false).reduce((a, x) => a + x.n, 0), live: live.find((x) => x.template === name)?.n ?? 0 },
      };
    })
    .filter((m) => template !== undefined || m.runs > 0 || m.churn.live > 0);
}

const pct = (n: number, of: number): string => (of ? `${Math.round((100 * n) / of)}%` : '0%');
const gradeWords = (m: Measures): string => (m.grade === null ? 'none graded' : `grade ${m.grade.toFixed(2)} over ${m.graded} graded`);
const line = (m: Measures): string => `${m.runs} runs; ${m.changes} changes, ${pct(m.undone, m.changes)} undone, ${pct(m.reworked, m.changes)} changed again, ${m.declined} declined, ${m.overturned} overturned; ${gradeWords(m)}`;

/** One job's measures as text, for `jobs/<name>`. */
export function measuresText(m: JobMeasures): string {
  const part = (title: string, by: Readonly<Record<string, Measures>>): string[] => (Object.keys(by).length > 1 ? [`### By ${title}`, '', ...Object.entries(by).map(([k, v]) => `- ${k}: ${line(v)}`), ''] : []);
  return [
    `## How its runs did here, the last ${MEASURE_DAYS} days`,
    '',
    `- ${line(m)}`,
    `- Installs: ${m.churn.live} live; ${m.churn.installed} installed, ${m.churn.removed} removed, ${m.churn.changed} changed, ${m.churn.switched} switched off`,
    '',
    ...part('version', m.by.version),
    ...part('model', m.by.model),
    ...part('guidance', m.by.guidance),
    ...part('space', m.by.space),
  ].join('\n');
}
