/**
 * What a plan needs from outside it before all of it can run (VAN-3211):
 * the unstarted work that its open work waits on, down every wait and
 * through the parts of an epic. A start of the plan brings that work along,
 * on the person's press, so the plan never stops at work nobody started.
 * Work somebody started comes by itself, and what a person set aside stays
 * aside until they bring it back: both end the walk.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf } from './access.ts';
import { NOT_BUILDERS } from './go.ts';
import { walkSql, type WalkItem } from './held-up.ts';

export interface Along {
  readonly item: WalkItem;
  /** The plan's open items that wait behind it, by key: in how many it is a wait, directly or not. */
  readonly behind: readonly string[];
  /** What waits on it directly, in the plan or among the work that comes along, by key. */
  readonly holds: readonly string[];
  /** The other work that comes along that it waits on itself, by key. */
  readonly after: readonly string[];
  /** The epics it is an open part of on the way: a wait on one ends when its parts do. */
  readonly epics: readonly string[];
}

export interface PlanNeeds {
  /** Unstarted work a start brings along, the one with the most behind it first. */
  readonly along: readonly Along[];
  /** Work set aside on purpose that some of the plan waits behind. */
  readonly aside: readonly Along[];
}

/** What a plan's open items, each marked by `by`, need from outside it. Pure. */
export function planNeeds(items: readonly WalkItem[]): PlanNeeds {
  const byId = new Map(items.map((i) => [i.id, i]));
  const found = new Map<string, { behind: Set<string>; holds: Set<string>; epics: Set<string> }>();
  const partOf = (parent: WalkItem, id: string): boolean => byId.get(id)?.parent_id === parent.id;
  for (const mine of items) {
    if (mine.by === null) continue;
    const seen = new Set<string>();
    // `from` is the item whose wait this is: an epic on the way stands for its open parts.
    const walk = (id: string, from: string, epics: readonly string[]): void => {
      const at = byId.get(id);
      if (!at) return;
      const inside = at.by !== null;
      const epic = at.next.some((n) => partOf(at, n));
      const takes = !inside && !epic && at.builds && !at.started;
      if (takes) {
        const f = found.get(id) ?? found.set(id, { behind: new Set(), holds: new Set(), epics: new Set() }).get(id)!;
        f.behind.add(mine.key);
        f.holds.add(from);
        for (const e of epics) f.epics.add(e);
      }
      if (seen.has(id)) return;
      seen.add(id);
      // Started work comes by itself, a person's own is theirs, and work set aside holds what is under it aside too.
      if (!inside && (at.started || at.aside || (!epic && !at.builds))) return;
      for (const n of at.next) walk(n, epic ? from : at.key, epic && partOf(at, n) ? [...epics, at.key] : []);
    };
    seen.add(mine.id);
    for (const n of mine.next) walk(n, mine.key, []);
  }
  const all = [...found].map(([id, f]) => ({ item: byId.get(id)!, behind: [...f.behind].sort(), holds: [...f.holds].sort(), epics: [...f.epics].sort() }));
  const row = (x: (typeof all)[number]): Along => ({ ...x, after: all.filter((o) => !o.item.aside && o !== x && o.holds.includes(x.item.key)).map((o) => o.item.key) });
  const most = (a: Along, b: Along): number => b.behind.length - a.behind.length || a.item.key.localeCompare(b.item.key, 'en', { numeric: true });
  return { along: all.filter((x) => !x.item.aside).map(row).sort(most), aside: all.filter((x) => x.item.aside).map(row).sort(most) };
}

/** What a plan needs from outside it, less what the reader may not put in a plan: work in a space they only read, or may not see. */
export async function needsOfPlan(ctx: AppContext, p: Principal, planId: string): Promise<PlanNeeds> {
  const items = await ctx.dbRead.query<WalkItem>(walkSql("seeds as (select i.id, 'plan'::text as by from items i where i.org_id = $1 and i.plan_id = $3 and i.class in ('not-started', 'in-progress'))"), [p.orgId, [...NOT_BUILDERS], planId]);
  if (!items.some((i) => i.by === null)) return { along: [], aside: [] };
  const { roles } = await reachOf(ctx, p);
  const needs = planNeeds(items);
  const mine = (x: Along): boolean => (roles.get(x.item.workspace_id) ?? 'viewer') !== 'viewer';
  return { along: needs.along.filter(mine), aside: needs.aside.filter(mine) };
}
