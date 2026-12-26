/**
 * A running sprint in one line (VAN-3211, where a plan lives): Today
 * carries one for each running sprint the reader owns or has work in, and
 * a space's Overview one for each of the space's. Its counts and its
 * forecast are the sprint's own zoom (plan-page.ts `sprintRead`), so the
 * line, the sprint's header, and Orchestrate say the same numbers. When
 * nothing runs, Today says how many of the reader's drafts were dated to
 * start by today, so a draft that never ran is not out of sight.
 *
 * A space's lineup card reads its sprints too: Now is the running
 * sprint's work, Next the first draft's, Later the backlog by priority,
 * each heading naming the sprint its rows come from.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, reachOf, visibleWhere, type Reach } from '../tracking/access.ts';
import { ASIDE } from '../tracking/zoom-read.ts';
import { PRIORITIES } from '../tracking/plan-graph.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import { dayOf } from '../day.ts';
import { itemUrl } from './work-views.ts';
import { sprintRead } from './plan-page.ts';
import type { SprintRow, WorkGroup } from './sprint-page.ts';

/** How many running sprints Today and an Overview draw before the rest fold to Orchestrate. */
export const LINES_SHOWN = 3;
/** How many rows each heading of the lineup card lists. */
export const LINEUP_ROWS = 4;

export interface SprintLine {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** The space it runs in, by name. */
  readonly space: string;
  /** Day 4 of 7. */
  readonly day?: string;
  readonly counts: Readonly<Record<WorkGroup, number>>;
  /** Its forecast's first phrase: Likely done Dec 26. */
  readonly likely?: string;
}

export interface SprintLines {
  readonly lines: readonly SprintLine[];
  /** Running sprints past the ones drawn. */
  readonly more: number;
  /** Orchestrate, where every sprint is. */
  readonly orchestrate: string;
  /** Nothing runs, and the reader owns drafts dated to start by today: their names, and Orchestrate's Plan tray. */
  readonly waiting?: { readonly names: readonly string[]; readonly href: string };
}

export interface LineupRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** Its group, its size, or its priority, in words. */
  readonly says: string;
  readonly you?: true;
}

export interface LineupBand {
  /** NOW · in Week 52, running. */
  readonly head: string;
  readonly rows: readonly LineupRow[];
}

/** A space's lineup from its sprints; absent while the space has no open sprint, when the card keeps its epics by horizon. */
export type SprintLineup = readonly LineupBand[];

const PLAN = `from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where i.org_id = $1 and k.root = 'plan' and not ${ASIDE}`;
const SAYS: Readonly<Record<WorkGroup, string>> = { you: 'needs you', building: 'building', ready: 'ready', waiting: 'waiting', shipped: 'shipped' };

async function linesOf(ctx: AppContext, p: Principal, reach: Reach, running: readonly { key: string; slug: string }[], name: (slug: string) => string, today: string): Promise<{ lines: SprintLine[]; reads: Map<string, Awaited<ReturnType<typeof sprintRead>>> }> {
  const reads = new Map<string, Awaited<ReturnType<typeof sprintRead>>>();
  const lines: SprintLine[] = [];
  for (const r of running.slice(0, LINES_SHOWN)) {
    const f = await findItem(ctx, p, r.key, reach);
    const read = await sprintRead(ctx, p, f, today);
    reads.set(r.key, read);
    const h = read.sprint.head;
    lines.push({ key: r.key, title: f.item.title, href: itemUrl(r.slug, r.key), space: name(r.slug), ...(h.day ? { day: h.day } : {}), counts: h.counts, ...(h.forecast[0] ? { likely: h.forecast[0] } : {}) });
  }
  return { lines, reads };
}

/** Today's lines: each running sprint the reader owns or has open work in, by end day; else their drafts dated to start by today. */
export async function todaySprints(ctx: AppContext, p: Principal, name: (slug: string) => string, today: string = dayOf()): Promise<SprintLines | undefined> {
  const reach = await reachOf(ctx, p);
  const vis = visibleWhere(reach, 3);
  const running = await ctx.dbRead.query<{ key: string; slug: string }>(
    `select i.key, w.slug as slug ${PLAN} and i.class = 'in-progress' and ${vis.sql}
        and ((i.owner_kind = 'user' and i.owner_id = $2)
          or exists (select 1 from items x where x.plan_id = i.id and x.owner_kind = 'user' and x.owner_id = $2 and x.class not in ('done', 'parked')))
      order by i.labels ->> 'end' nulls last, i.key`,
    [p.orgId, p.userId, ...vis.params],
  );
  const orchestrate = '/orchestrate';
  if (running.length) {
    const { lines } = await linesOf(ctx, p, reach, running, name, today);
    return { lines, more: running.length - lines.length, orchestrate };
  }
  const drafts = await ctx.dbRead.query<{ title: string }>(
    `select i.title ${PLAN} and i.class = 'not-started' and i.owner_kind = 'user' and i.owner_id = $2 and i.labels ->> 'start' <= $${3 + vis.params.length} and ${vis.sql}
      order by i.labels ->> 'start', i.key`,
    [p.orgId, p.userId, ...vis.params, today],
  );
  return drafts.length ? { lines: [], more: 0, orchestrate, waiting: { names: drafts.map((d) => d.title), href: `${orchestrate}?stop=plan` } } : undefined;
}

const bandRows = (rows: readonly SprintRow[], says: (r: SprintRow) => string): LineupRow[] =>
  rows.slice(0, LINEUP_ROWS).map((r) => ({ key: r.key, title: r.title, href: r.url, says: says(r), ...(r.group === 'you' ? { you: true as const } : {}) }));

/** A space's lines, and its lineup card's bands, from the sprints it holds. */
export async function spaceSprints(ctx: AppContext, p: Principal, ws: { readonly id: string; readonly slug: string; readonly name: string }, today: string = dayOf()): Promise<{ readonly lines?: SprintLines; readonly lineup?: SprintLineup }> {
  const reach = await reachOf(ctx, p);
  const vis = visibleWhere(reach, 3);
  const plans = await ctx.dbRead.query<{ key: string; title: string; class: string; slug: string }>(
    `select i.key, i.title, i.class, w.slug as slug ${PLAN} and i.workspace_id = $2 and i.class in ('in-progress', 'not-started') and ${vis.sql}
      order by i.labels ->> 'end' nulls last, i.labels ->> 'start' nulls last, i.key`,
    [p.orgId, ws.id, ...vis.params],
  );
  if (!plans.length) return {};
  const running = plans.filter((x) => x.class === 'in-progress');
  const { lines, reads } = await linesOf(ctx, p, reach, running, () => ws.name, today);
  const bands: LineupBand[] = [];
  const now = running[0] ? reads.get(running[0].key) : undefined;
  if (running[0] && now) {
    const open = [...now.sprint.rows].filter((r) => r.group !== 'shipped').sort((a, b) => Number(b.group === 'you') - Number(a.group === 'you'));
    bands.push({ head: `Now · in ${running[0].title}, running`, rows: bandRows(open, (r) => SAYS[r.group]) });
  }
  const draft = plans.find((x) => x.class === 'not-started');
  if (draft) {
    const read = await sprintRead(ctx, p, await findItem(ctx, p, draft.key, reach), today);
    bands.push({ head: `Next · in ${draft.title}, a draft`, rows: bandRows(read.sprint.rows.filter((r) => r.group !== 'shipped'), (r) => (r.tee ? `size ${r.tee}` : 'no size')) });
  }
  const vb = visibleWhere(reach, 4);
  const later = await ctx.dbRead.query<{ key: string; title: string; slug: string; priority: string | null }>(
    `select i.key, i.title, w.slug as slug, i.labels ->> 'priority' as priority
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.workspace_id = $2 and i.plan_id is null and i.class = 'not-started' and coalesce(k.root, '') <> all($3::text[])
        and not exists (select 1 from item_rows c where c.parent_id = i.id) and ${vb.sql}
      order by coalesce(array_position($${4 + vb.params.length}::text[], i.labels ->> 'priority'), ${PRIORITIES.length + 1}), i.rank collate "C" nulls last, i.key
      limit ${LINEUP_ROWS}`,
    [p.orgId, ws.id, [...NOT_WORK], ...vb.params, PRIORITIES],
  );
  bands.push({ head: 'Later · the backlog, by priority', rows: later.map((r) => ({ key: r.key, title: r.title, href: itemUrl(r.slug, r.key), says: r.priority ?? 'no priority' })) });
  return { ...(running.length ? { lines: { lines, more: running.length - lines.length, orchestrate: `/w/${encodeURIComponent(ws.slug)}/orchestrate` } } : {}), lineup: bands };
}
