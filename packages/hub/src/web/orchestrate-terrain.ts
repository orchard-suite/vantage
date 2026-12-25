/**
 * What Orchestrate's map reads beside the schedule (VAN-3180 point 10):
 * the snags on each epic and each item in no epic over the days the map
 * adds up, each loose item's section where it has one, and when each
 * place's work in no epic last shipped. Every number is a kept row
 * (VAN-3123): snags from `top_days`, the rest from the items' own rows.
 */
import type { ScheduleData } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { SchedulePlace } from '../tracking/schedule.ts';
import { WORK_ROOT } from '../tracking/schedule.ts';
import { TOP_DAYS } from '../friction/tops.ts';
import { dayOf } from '../day.ts';

/** How far back the map looks for the last item in no epic that shipped. */
export const SHIPPED_DAYS = 90;

/** The four ways the map colors its tiles; size is always open parts. */
export const LENSES = ['state', 'sitting', 'blocked', 'friction'] as const;
export type Lens = (typeof LENSES)[number];

export interface ZoomTerrain {
  /** Snags in the last `days` days, by key: each epic, and each item in no epic, where it had any. */
  readonly friction: Readonly<Record<string, number>>;
  readonly days: number;
  /** Each item in no epic's section, by key, where it has one. */
  readonly section: Readonly<Record<string, string>>;
  /** When each place's work in no epic last shipped, by section, within `shippedDays`. */
  readonly looseShipped: readonly { readonly lane: string; readonly section?: string; readonly at: string }[];
  readonly shippedDays: number;
}

/** The map's reads for the schedule in view, as the reader may see it. */
export async function terrainOf(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], schedule: ScheduleData): Promise<ZoomTerrain> {
  const epics = schedule.programs.flatMap((x) => x.streams.map((s) => s.key));
  const loose = schedule.programs.flatMap((x) => Object.values(x.cards).filter((c) => !c.stream).map((c) => c.key));
  const keys = [...epics, ...loose];
  const spaces = [...new Set(places.flatMap((x) => x.workspaces))];
  const since = dayOf(Date.now() - (TOP_DAYS - 1) * 86_400_000);
  const [snags, sections, shipped] = await Promise.all([
    keys.length
      ? ctx.dbRead.query<{ key: string; n: number }>(
          `select i.key, sum(t.n)::int as n from top_days t join items i on i.id = t.item_id where t.org_id = $1 and t.day >= $2 and i.key = any($3::text[]) group by i.key`,
          [p.orgId, since, keys],
        )
      : [],
    loose.length
      ? ctx.dbRead.query<{ key: string; section: string }>(`select key, labels->>'section' as section from items where org_id = $1 and key = any($2::text[]) and labels ? 'section'`, [p.orgId, loose])
      : [],
    spaces.length
      ? ctx.dbRead.query<{ workspace_id: string; scope: string | null; section: string | null; at: Date }>(
          `select i.workspace_id, coalesce(i.scope, w.scope) as scope, i.labels->>'section' as section, max(i.state_since) as at
             from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
            where i.org_id = $1 and i.workspace_id = any($2::text[]) and i.class = 'done' and i.state_since > now() - make_interval(days => $3) and ${WORK_ROOT}
              and not exists (select 1 from item_above a where a.item_id = i.id) and not exists (select 1 from item_above b where b.above_id = i.id)
            group by 1, 2, 3`,
          [p.orgId, spaces, SHIPPED_DAYS],
        )
      : [],
  ]);
  // Each row goes to the place that holds it; a place keeps the newest of its rows for each section.
  const newest = new Map<string, { lane: string; section?: string; at: string }>();
  for (const r of shipped) {
    const lane = places.find((x) => x.workspaces.includes(r.workspace_id) && (!x.holds || x.holds(r.workspace_id, r.scope)))?.id;
    if (!lane) continue;
    const at = r.at.toISOString();
    for (const section of r.section ? [r.section, undefined] : [undefined]) {
      const k = `${lane}\n${section ?? ''}`;
      const was = newest.get(k);
      if (!was || was.at < at) newest.set(k, { lane, ...(section ? { section } : {}), at });
    }
  }
  return {
    friction: Object.fromEntries(snags.filter((r) => r.n > 0).map((r) => [r.key, r.n])),
    days: TOP_DAYS,
    section: Object.fromEntries(sections.filter((r) => r.section).map((r) => [r.key, r.section])),
    looseShipped: [...newest.values()],
    shippedDays: SHIPPED_DAYS,
  };
}
