/**
 * The gaps in a plan (VAN-3126): what Orchestrate's Gaps layer marks beside
 * each item's own (an outcome with no parts, work with no day, a wait on
 * work nobody holds). These are the plan's: a milestone its path passes,
 * an accepted decision that says what it means for the code and that no
 * item carries, a program with open work and no change for two weeks, and
 * an open goal no open work moves. Each is worked out from what the hub
 * holds, never stored.
 */
import type { PlanGap, RoadmapMilestone } from '@vantage/layout';
import { qualifiedRef } from '@vantage/model';
import type { AppContext } from '../context.ts';
import { recordUrl } from '../decisions/read.ts';
import { visibleWhere, type Reach } from './access.ts';

/** Days a program with open work may go with no change before it reads as quiet. */
export const QUIET_PROGRAM_DAYS = 14;

/** The most gaps of one kind a map names. */
const GAPS_MAX = 20;

/** The words a record uses to say what it owes (decide skill, step 5). */
const OWES = '%what this means for the code%';

export interface GapLane {
  readonly id: string;
  readonly text: string;
  readonly work: number;
  /** The day its newest open item last changed. */
  readonly last?: string;
}

export interface GapsInput {
  readonly milestones: readonly RoadmapMilestone[];
  readonly lanes: readonly GapLane[];
  /** The spaces the plan lives in, by id. */
  readonly workspaces: readonly string[];
  readonly today: string;
}

const itemUrl = (workspace: string, key: string): string => `/w/${encodeURIComponent(workspace)}/work/${encodeURIComponent(key)}`;

const daysBefore = (day: string, n: number): string => new Date(Date.parse(day) - n * 86_400_000).toISOString().slice(0, 10);

export async function planGaps(ctx: AppContext, orgId: string, reach: Reach, g: GapsInput): Promise<PlanGap[]> {
  const out: PlanGap[] = [];
  for (const m of g.milestones.filter((x) => x.atRisk).slice(0, GAPS_MAX)) out.push({ kind: 'milestone-late', key: m.key, title: m.title, why: `its path lands ${m.p85 ?? 'with no forecast'}, after its date ${m.date ?? 'not set'}` });
  const quiet = daysBefore(g.today, QUIET_PROGRAM_DAYS);
  for (const l of g.lanes.filter((x) => x.work > 0 && x.last !== undefined && x.last < quiet).slice(0, GAPS_MAX)) out.push({ kind: 'quiet-program', key: l.id, title: l.text, why: `${l.work} open, and nothing changed since ${l.last}` });
  if (!g.workspaces.length) return out;
  const records = await ctx.dbRead.query<{ prefix: string; number: number; title: string; slug: string }>(
    `select r.prefix, d.number, d.title, w.slug from decisions d join decision_registries r on r.id = d.registry_id join workspaces w on w.id = r.workspace_id
      where d.org_id = $1 and r.workspace_id = any($2::text[]) and d.status = 'accepted' and d.decision ilike $3
        and not exists (select 1 from item_links l where l.rel = 'decision' and l.target = d.id)
      order by d.decided_on desc nulls last limit ${GAPS_MAX}`,
    [orgId, [...g.workspaces], OWES],
  );
  for (const r of records) {
    const ref = qualifiedRef(r.prefix, r.number);
    out.push({ kind: 'decision-owes', key: ref, title: r.title, url: recordUrl(r.slug, ref), why: 'it says what it means for the code, and no item carries it' });
  }
  const vis = visibleWhere(reach, 3);
  const goals = await ctx.dbRead.query<{ key: string; title: string; slug: string }>(
    `select i.key, i.title, w.slug from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.workspace_id = any($2::text[]) and coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'goal' and i.class in ('not-started', 'in-progress') and ${vis.sql}
        and not exists (select 1 from item_links l join items s on s.id = l.item_id where l.rel = 'toward' and l.target = i.id and s.class in ('not-started', 'in-progress'))
        and not exists (select 1 from items c where c.parent_id = i.id and c.class in ('not-started', 'in-progress'))
      order by i.key limit ${GAPS_MAX}`,
    [orgId, [...g.workspaces], ...vis.params],
  );
  for (const r of goals) out.push({ kind: 'goal-unmoved', key: r.key, title: r.title, url: itemUrl(r.slug, r.key), why: 'no open work moves it' });
  return out;
}
