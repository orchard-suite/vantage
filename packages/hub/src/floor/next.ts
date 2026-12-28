/**
 * What comes after the builders at work now, on the day of runs: each
 * piece of work a person started that no builder is at yet, because it
 * waits on other work or on a free builder, with when it is likely to
 * start. The whole organization's started work is played forward by the
 * one engine a plan's likely end reads (tracking/plan-likely.ts), under
 * the same builder limits the check holds a start by, in the order the
 * check starts it; the reader is shown only what they may see of it.
 *
 * A time is never guessed. Work past its usual time, or that nothing
 * measured, has no end anyone can say, so what comes after it has none.
 * Started work that waits on a person or a machine is not next: whose
 * move it is says that, on At work now's own list.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { spaces as spacesOf } from '../shared/facts.ts';
import { startsIn } from '../starters.ts';
import { visibleWhere, type Reach } from '../tracking/access.ts';
import { DATE_WAIT, openWaits, type OpenWait } from '../tracking/facts.ts';
import { builderSeats, buildersAtWork } from '../tracking/fuse.ts';
import { atWork, GO_OPEN, groupOf, handsOut, NOT_BUILDERS, WALKED_IN } from '../tracking/go.ts';
import { scopeArgs, scopeSql, scopeTree } from '../tracking/owner.ts';
import { needsOf } from '../tracking/plan-fit.ts';
import { playForward, type AheadTime, type AheadWork } from '../tracking/plan-likely.ts';
import { usualMinutes } from '../tracking/sizes.ts';
import { starterNames } from '../tracking/started.ts';
import { floorReach, type FloorFilter } from './read.ts';

/** One piece of started work that comes next. */
export interface NextItem {
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  /** Who started it. */
  readonly person: { readonly id: string; readonly name: string };
  readonly size?: string;
  /** How long work of its size takes, in minutes. */
  readonly minutes?: number;
  /** When it is likely to start, in milliseconds; none when nobody can say. */
  readonly start?: number;
  /** What it starts after; none when it waits only for a free builder. */
  readonly after?: NextAfter;
  /** All the open work it waits on that the reader may see, by key. */
  readonly waits: readonly string[];
  /** The reader may start it now. */
  readonly starts: boolean;
}

/** What a piece of work starts after, as this reader is told of it: no name when they may not see it. */
export interface NextAfter {
  readonly name?: string;
  /** Why nobody can say when that ends: a builder is past its usual time, nothing like it was measured, it is in line with no time itself, or nobody started it. */
  readonly open?: 'late' | 'unmeasured' | 'line' | 'idle';
}

/** A plan nobody started whose work a builder is at: how much more it holds. */
export interface NextDraft {
  readonly key: string;
  readonly title: string;
  readonly more: number;
  /** The reader's own plan. */
  readonly yours: boolean;
}

export interface NextRead {
  readonly items: readonly NextItem[];
  readonly drafts: readonly NextDraft[];
}

export const NOTHING_NEXT: NextRead = { items: [], drafts: [] };

interface Row {
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly workspace_id: string;
  readonly scope: string | null;
  readonly kind_id: string;
  readonly root: string | null;
  readonly size: string | null;
  readonly by: string;
  readonly past: boolean;
  readonly move: string | null;
  readonly busy: boolean;
  /** Minutes a builder has been at it: 0 on its way there, and null when it is at a part of it. */
  readonly spent: number | null;
  readonly shown: boolean;
  readonly waits: readonly OpenWait[];
}

/** What comes next for the reader, under the day's own filters. */
export async function nextUp(ctx: AppContext, p: Principal, f: FloorFilter, now: number): Promise<NextRead> {
  const [reach, tree, working, { limits, seats }] = await Promise.all([floorReach(ctx, p, f), f.scope ? scopeTree(ctx.db, p.orgId, f.scope) : undefined, buildersAtWork(ctx.dbRead, p.orgId), builderSeats(ctx.dbRead, p.orgId)]);
  const params: unknown[] = [p.orgId, working.map((w) => w.key)];
  const at = (v: unknown): string => `$${params.push(v)}`;
  const vis = visibleWhere(reach, params.length + 1);
  params.push(...vis.params);
  const here = [vis.sql, ...(tree ? [scopeSql(1, params.push(...scopeArgs(tree)) - 1)] : []), ...(f.workspace ? [`i.workspace_id = ${at(f.workspace)}`] : []), ...(f.person ? [`i.go ->> 'by' = ${at(f.person)}`] : [])].join(' and ');
  // The check's own order: the group started last goes first; inside a plan its order holds, and elsewhere the newest start.
  const rows = await ctx.dbRead.query<Row>(
    `select i.key, i.title, w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope, i.kind_id, k.root, i.labels ->> 'size' as size,
            i.go ->> 'by' as by, coalesce((i.go ->> 'past')::boolean, false) as past, i.go ->> 'move' as move, i.key = any($2::text[]) as busy, (${here}) as shown,
            case when i.claim_until > now() then (select extract(epoch from now() - max(e.at))::float8 / 60 from item_events e where e.item_id = i.id and e.type = 'claimed')
                 when not exists (select 1 from item_links pl join items pt on pt.id = pl.item_id where pl.rel = 'part-of' and pl.target = i.id and pt.claim_until > now()) then 0 end as spent,
            ${openWaits(vis.sql)} as waits
       from items i join workspaces w on w.id = i.workspace_id join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and exists (select 1 from items g where g.id = i.id and ${GO_OPEN} and (g.key = any($2::text[]) or not ${WALKED_IN}))
        and (i.key = any($2::text[]) or (not coalesce((i.go ->> 'paused')::boolean, false) and jsonb_array_length(i.questions) = 0 and i.go ->> 'held' is distinct from 'right' and not ${atWork('i')} and not ${DATE_WAIT}))
      order by max(i.go ->> 'at') over (partition by ${groupOf('i')}) desc, i.plan_rank collate "C" nulls last, i.go ->> 'at' desc, i.key`,
    params,
  );
  const shown = rows.filter((r) => r.shown);
  // Work that waits on nothing is next only while a limit holds it; else it starts now, or its person or their machine has the move.
  const stands = (r: Row): boolean => r.busy || (r.waits.length > 0 && !r.past) || r.move === 'held';
  const queue = rows.filter(stands);
  if (!queue.some((r) => r.shown)) return NOTHING_NEXT;
  const minutes = await usualOf(ctx, p, queue);
  const inside = new Set(queue.map((r) => r.key));
  const work = queue.map((r): AheadWork => {
    const usual = minutes.get(r.key);
    const names = r.past || r.busy ? [] : r.waits.map((w) => w.name);
    const left = usual !== undefined && r.spent !== null && usual > r.spent ? usual - r.spent : null;
    return { key: r.key, ...(usual !== undefined ? { minutes: usual } : {}), ...(r.busy ? { left } : {}), waits: names.filter((n) => inside.has(n)), outside: names.filter((n) => !inside.has(n)), seats: seats(r.scope) };
  });
  const times = playForward(work, limits);
  const byKey = new Map(queue.map((r) => [r.key, r]));
  const [names, starts, spaces] = await Promise.all([starterNames(ctx, p.orgId), startsIn(ctx.dbRead, p), spacesOf(ctx.dbRead, p.orgId)]);
  const may = (id: string): boolean => {
    const ws = spaces.byId.get(id);
    return !!ws && starts(ws);
  };
  const items = queue
    .filter((r) => r.shown && !r.busy)
    .flatMap((r): NextItem[] => {
      const t = times.get(r.key)!;
      // Nothing holds it, so it is on its way now.
      if (t.start === 0) return [];
      const after = afterOf(r, t, times, byKey, minutes);
      const usual = minutes.get(r.key);
      return [
        {
          key: r.key,
          title: r.title,
          workspace: r.workspace,
          person: { id: r.by, name: names.get(r.by) ?? 'Someone' },
          ...(r.size ? { size: r.size } : {}),
          ...(usual !== undefined ? { minutes: usual } : {}),
          ...(t.start !== undefined ? { start: now + t.start * 60_000 } : {}),
          ...(after ? { after } : {}),
          waits: r.past ? [] : r.waits.flatMap((w) => (w.seen ? [w.name] : [])),
          starts: handsOut(p, reach.roles.get(r.workspace_id), r.root) && may(r.workspace_id),
        },
      ];
    })
    .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity) || 0);
  const drafts = await draftsOf(ctx, p, shown.filter((r) => r.busy).map((r) => r.key), reach);
  return { items, drafts };
}

/** How long each piece takes, in minutes: what its kind measured for its size, else what the size took across every kind. */
async function usualOf(ctx: AppContext, p: Principal, rows: readonly Row[]): Promise<ReadonlyMap<string, number>> {
  const own = await needsOf(ctx, p, rows.map((r) => ({ kindId: r.kind_id, root: r.root, size: r.size, ownerUser: null })));
  const usual = own.some((h) => h === undefined) ? await usualMinutes(ctx, p) : new Map<string, number>();
  return new Map(rows.flatMap((r, i) => {
    const h = own[i];
    const m = typeof h === 'number' ? h * 60 : r.size ? usual.get(r.size) : undefined;
    return m === undefined ? [] : [[r.key, m] as const];
  }));
}

/** What the item starts after, in the reader's sight, and why its end is not known when it is not. */
function afterOf(r: Row, t: AheadTime, times: ReadonlyMap<string, AheadTime>, byKey: ReadonlyMap<string, Row>, minutes: ReadonlyMap<string, number>): NextAfter | undefined {
  if (!t.after) return undefined;
  const wait = r.waits.find((w) => w.name === t.after);
  const on = byKey.get(t.after);
  const why = (): NonNullable<NextAfter['open']> => (!on ? 'idle' : !minutes.has(on.key) ? 'unmeasured' : on.busy ? 'late' : 'line');
  const open = t.start === undefined ? why() : undefined;
  return { ...(wait?.seen ? { name: t.after } : {}), ...(open ? { open } : {}) };
}

/** The plans nobody started that hold work a builder is at, each with the rest of its work a builder takes and nobody started. */
async function draftsOf(ctx: AppContext, p: Principal, busy: readonly string[], reach: Reach): Promise<NextDraft[]> {
  if (!busy.length) return [];
  const vis = visibleWhere(reach, 4);
  return ctx.dbRead.query<NextDraft>(
    `select d.key, d.title, d.more, d.yours from (
       select i.key, i.title, coalesce(i.owner_kind = 'user' and i.owner_id = $1, false) as yours,
              (select count(*)::int from items x join item_kinds xk on xk.id = x.kind_id where x.plan_id = i.id and x.class in ('not-started', 'in-progress') and x.go is null and coalesce(xk.root, '') <> all($2::text[])) as more
         from items i where i.class = 'not-started' and i.id in (select b.plan_id from items b where b.org_id = i.org_id and b.key = any($3::text[])) and ${vis.sql}) d
      where d.more > 0 order by d.title`,
    [p.userId, [...NOT_BUILDERS], [...busy], ...vis.params],
  );
}
