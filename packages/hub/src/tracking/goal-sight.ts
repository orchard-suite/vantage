/**
 * A goal's line of sight (VAN-2035): every goal above it by `part-of`,
 * through every parent, to the top, and the goals beside it under each
 * parent. A reader of a goal sees this little of each of them: its key,
 * title, owner, state, period, its share of that parent, and its progress
 * with its pace. Its body, notes, measures, attestations, files, and the
 * work toward it stay with its own readers, so the line opens no goal. A
 * goal in a protected area the reader is not cleared for is counted, with
 * its share, and never named. What a goal carries of a parent is its
 * fraction by the rollup's own share rule (goal-parts.ts), multiplied up
 * each line and added where lines meet.
 */
import type { StateClass } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { reachOf, visibleWhere } from './access.ts';
import { CHILDREN_MAX, DEPTH, childrenOf, ownOf, partsTree, periodOf, shareUnder, towardOf } from './goal.ts';
import { isBehind, paceIn, type GoalPeriod } from './goal-pace.ts';
import { fractions, hasOwnSlot, totalOf } from './goal-parts.ts';
import { ownerLabels } from './owner.ts';
import type { ItemState, LabelValue, Owner } from './state.ts';

/** A goal as a reader of another goal on its line sees it. */
export interface SightGoal {
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly state: string;
  readonly class: StateClass;
  readonly owner?: string;
  readonly period?: GoalPeriod;
  /** Its total, the two parts added. */
  readonly progress?: number;
  readonly attributed?: number;
  readonly attested: number;
  readonly pace?: number;
  readonly behind?: true;
  /** The reader may not open it: they see this and nothing more. */
  readonly closed?: true;
}

/** A goal beside another under one parent, with its share of that parent. With no `goal`, it sits in a protected area the reader is not cleared for: counted, never named. */
export interface SightBeside {
  readonly goal?: SightGoal;
  readonly share?: number;
}

/** One parent on a goal's line. */
export interface SightStep {
  /** The parent; absent when it sits in a protected area the reader is not cleared for. */
  readonly goal?: SightGoal;
  /** The share of this parent the goal below holds, as its link names it. */
  readonly share?: number;
  /** The fraction of this parent the goal below counts for, 0 to 1, by the rollup's share rule. */
  readonly carries: number;
  /** The other goals under this parent, the first `CHILDREN_MAX`. */
  readonly beside: readonly SightBeside[];
  /** How many more sit beside it, not listed. */
  readonly more: number;
  /** This parent's own parents. */
  readonly above: readonly SightStep[];
}

export interface GoalSight {
  readonly key: string;
  readonly above: readonly SightStep[];
  /** What the goal carries of each goal at the top of a line, the most first. */
  readonly tops: readonly { readonly goal?: SightGoal; readonly carries: number }[];
}

interface Row {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: StateClass;
  readonly labels: Readonly<Record<string, LabelValue>>;
  readonly owner_kind: Owner['kind'] | null;
  readonly owner_id: string | null;
  readonly workspace: string;
  readonly area: boolean;
  readonly seen: boolean;
}

/** One goal's line of sight, as `p` may read it. The caller has already read the goal itself. */
export async function sightOf(ctx: AppContext, p: Principal, item: Pick<ItemState, 'id' | 'key'>, day: string = dayOf()): Promise<GoalSight> {
  const db = ctx.dbRead;
  // Climb: each level's links up, until no goal has a parent or the climb is as high as a rollup is deep.
  const ups = new Map<string, { parent: string; share: number | null }[]>();
  let frontier = [item.id];
  for (let depth = 0; depth < DEPTH && frontier.length; depth++) {
    const links = await db.query<{ item_id: string; target: string; share: number | null }>("select item_id, target, share from item_links where rel = 'part-of' and item_id = any($1::text[]) order by ord", [frontier]);
    for (const l of links) ups.set(l.item_id, [...(ups.get(l.item_id) ?? []), { parent: l.target, share: l.share }]);
    frontier = [...new Set(links.map((l) => l.target))].filter((id) => !ups.has(id));
    for (const id of frontier) ups.set(id, []);
  }
  const parentIds = [...new Set([...ups.values()].flat().map((u) => u.parent))];
  if (!parentIds.length) return { key: item.key, above: [], tops: [] };

  const kids = await childrenOf(db, parentIds);
  const vis = visibleWhere(await reachOf(ctx, p), 2);
  const rows = new Map(
    (
      await db.query<Row>(
        `select i.id, i.key, i.title, i.state, i.class, i.labels, i.owner_kind, i.owner_id, w.slug as workspace, w.kind = 'area' as area, ${vis.sql} as seen
           from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
          where i.id = any($1::text[]) and coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'goal'`,
        [[...new Set([...parentIds, ...kids.map((k) => k.id)])], ...vis.params],
      )
    ).map((r) => [r.id, r]),
  );
  const all = [...rows.values()];
  const parts = await partsTree(db, all.map((r) => ({ id: r.id, labels: r.labels, owned: r.owner_id !== null })));
  const toward = await towardOf(db, parentIds);
  const owners = await ownerLabels(db, all.map((r) => (r.owner_kind && r.owner_id ? { kind: r.owner_kind, id: r.owner_id } : null)));

  const view = (id: string): SightGoal | undefined => {
    const r = rows.get(id);
    if (!r || (r.area && !r.seen)) return undefined;
    const g = parts.get(id) ?? { attested: 0 };
    const progress = totalOf(g);
    const period = periodOf(r.labels);
    const pace = paceIn(period, day);
    const owner = r.owner_kind && r.owner_id ? owners.get(`${r.owner_kind}:${r.owner_id}`) : undefined;
    return {
      key: r.key,
      title: r.title,
      workspace: r.workspace,
      state: r.state,
      class: r.class,
      ...(owner ? { owner } : {}),
      ...(period ? { period } : {}),
      ...(progress !== undefined ? { progress } : {}),
      ...(g.attributed !== undefined ? { attributed: g.attributed } : {}),
      attested: g.attested,
      ...(pace !== undefined ? { pace } : {}),
      ...(isBehind(progress ?? 0, pace) ? { behind: true as const } : {}),
      ...(r.seen ? {} : { closed: true as const }),
    };
  };

  /** The fraction of a parent that one of its children counts for: its place among the parent's children and its owner's own work. */
  const carried = (parent: string, child: string): number => {
    const r = rows.get(parent);
    const under = kids.filter((k) => k.parent === parent);
    const at = under.findIndex((k) => k.id === child);
    if (!r || at < 0) return 0;
    const own = ownOf(r.labels, toward.get(parent), r.owner_id !== null);
    const self = hasOwnSlot(own) ? [own.weight] : [];
    return fractions([...self, ...under.map(shareUnder)])[self.length + at] ?? 0;
  };

  const tops = new Map<string, number>();
  const climb = (below: string, weight: number, path: ReadonlySet<string>): SightStep[] =>
    (ups.get(below) ?? [])
      .filter((u) => rows.has(u.parent) && !path.has(u.parent))
      .map((u) => {
        const carries = carried(u.parent, below);
        const beside = kids.filter((k) => k.parent === u.parent && k.id !== below);
        const above = climb(u.parent, weight * carries, new Set([...path, u.parent]));
        if (!above.length) tops.set(u.parent, (tops.get(u.parent) ?? 0) + weight * carries);
        const goal = view(u.parent);
        const share = shareUnder(u);
        return {
          ...(goal ? { goal } : {}),
          ...(share !== undefined ? { share } : {}),
          carries,
          beside: beside.slice(0, CHILDREN_MAX).map((k) => {
            const g = view(k.id);
            const s = shareUnder(k);
            return { ...(g ? { goal: g } : {}), ...(s !== undefined ? { share: s } : {}) };
          }),
          more: Math.max(0, beside.length - CHILDREN_MAX),
          above,
        };
      });
  const above = climb(item.id, 1, new Set([item.id]));
  return {
    key: item.key,
    above,
    tops: [...tops]
      .sort((a, b) => b[1] - a[1])
      .map(([id, carries]) => {
        const goal = view(id);
        return { ...(goal ? { goal } : {}), carries };
      }),
  };
}
