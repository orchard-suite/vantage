/**
 * Builders with nothing to do, and the work that could use them: the line
 * over Today's asks, and the one under At work now (VAN-3180). It names
 * the reader's first plan that is ready, and the epic in no plan that the
 * most work waits behind (tracking/start-order.ts). It is read only while
 * builders are free, and said only when some work is ready for them.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { startReach } from '../starters.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { buildersStanding } from '../tracking/fuse.ts';
import { stillNeeding, type StreamNext } from '../tracking/next.ts';
import { startedOf } from '../tracking/start-beyond.ts';
import type { SchedulePlace } from '../tracking/schedule.ts';
import { ASIDE } from '../tracking/zoom-read.ts';
import { keptStreams } from '../program/lineups.ts';
import type { FreeEpic, Idle } from './orchestrate-page-model.ts';
import { itemUrl } from './work-views.ts';

const OPEN = "('not-started', 'in-progress')";

/** The epic to start that no plan holds any of: it may start whole, the reader may start it, and the most work waits behind it. `places` keeps it to theirs. */
export async function freeEpic(ctx: AppContext, p: Principal, places?: readonly SchedulePlace[]): Promise<FreeEpic | undefined> {
  const db = ctx.dbRead;
  const [streams] = await stillNeeding(db, p.orgId, [await keptStreams(db, p.orgId)]);
  const whole = (streams ?? []).filter((s): s is StreamNext & { top: NonNullable<StreamNext['top']>; start: NonNullable<StreamNext['start']> } => !s.running && !!s.top && s.start?.needs.length === 0);
  if (!whole.length) return undefined;
  const vis = visibleWhere(await reachOf(ctx, p), 2);
  const rows = await db.query<{ id: string; key: string; slug: string; workspace_id: string; scope: string | null; space: string }>(
    `select i.id, i.key, w.slug, i.workspace_id, coalesce(i.scope, w.scope) as scope, coalesce(s.name, w.name) as space
       from items i join workspaces w on w.id = i.workspace_id left join scopes s on s.org_id = i.org_id and s.id = coalesce(i.scope, w.scope)
      where i.id = any($1::text[]) and i.class in ${OPEN} and ${vis.sql}
        and not exists (select 1 from items c join items pl on pl.id = c.plan_id and pl.class in ${OPEN} where c.parent_id = i.id and c.class in ${OPEN})`,
    [whole.map((s) => s.top.id), ...vis.params],
  );
  const reach = await startReach(ctx.db, p.userId, rows.map((r) => r.id));
  const started = await startedOf(db, p.orgId, whole.map((s) => s.start.first.key));
  const by = new Map(rows.map((r) => [r.id, r]));
  const placeOf = (r: (typeof rows)[number]): SchedulePlace | undefined => places?.find((x) => x.workspaces.includes(r.workspace_id) && (!x.holds || x.holds(r.workspace_id, r.scope)));
  const may = whole
    .filter((s) => {
      const r = by.get(s.top.id);
      return r && reach.get(r.id) === 'starts' && !started.has(s.start.first.key) && (!places || placeOf(r));
    })
    .sort((a, b) => b.start.behind - a.start.behind);
  if (!may[0]) return undefined;
  const { top, start } = may[0];
  const r = by.get(top.id)!;
  return { key: top.key, title: top.title, href: itemUrl(r.slug, r.key), place: placeOf(r)?.name ?? r.space, parts: start.parts, behind: start.behind };
}

/** Today's line: nobody builds anything, and the reader has work that is ready. */
export async function idleToday(ctx: AppContext, p: Principal): Promise<Idle | undefined> {
  const db = ctx.dbRead;
  const { at, of } = await buildersStanding(db, p.orgId, null);
  if (at || of === 0) return undefined;
  const [plan] = await db.query<{ key: string; title: string; slug: string; open: number }>(
    `select i.key, i.title, w.slug, c.open from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
       cross join lateral (select count(*)::int as open from items x where x.plan_id = i.id and x.class in ${OPEN}) c
      where i.org_id = $1 and k.root = 'plan' and i.class = 'not-started' and not ${ASIDE} and c.open > 0
        and ((i.owner_kind = 'user' and i.owner_id = $2) or (i.owner_kind = 'team' and i.owner_id = any($3::text[])))
      order by i.updated_at desc, i.key limit 1`,
    [p.orgId, p.userId, [...(p.teamIds ?? [])]],
  );
  const epic = plan ? undefined : await freeEpic(ctx, p);
  if (!plan && !epic) return undefined;
  return { ...(of !== undefined ? { free: of } : {}), ...(plan ? { plan: { title: plan.title, href: `/orchestrate?tab=plans&at=${encodeURIComponent(plan.key)}`, open: plan.open } } : {}), ...(epic ? { epic } : {}) };
}
