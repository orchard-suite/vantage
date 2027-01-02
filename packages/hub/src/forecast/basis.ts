/**
 * What an open item's forecast draws from (VAN-3050, VAN-3058): the cycle
 * times of finished work like it, and how fast its lane finishes work. Pure.
 */
import type { Flow, Group } from './flow.ts';
import type { PlanItem, SimulateOptions } from './simulate.ts';

/** How many cycle times a group needs before a forecast draws from it alone. */
export const MIN_SAMPLES = 5;
/** How many finished runs of a step a forecast needs before it draws from them alone (VAN-0007). */
export const STEP_MIN = 3;

/** Where an item's cycle times come from: the earlier runs of its step, its team's finished items, the hours its team states, its owner's finished items, its kind's, or all of them. */
export interface Basis {
  readonly group: 'step' | 'scope' | 'stated' | 'owner' | 'kind' | 'all' | 'parts';
  /** A team by its scope's id, an owner by `user:<id>` or `team:<id>`, or the words themselves. */
  readonly name: string;
  readonly n: number;
  /** The size its samples share, when the item drew only from items of its size. */
  readonly size?: string | undefined;
  /** The size its samples were scaled to, when too few items of its size finished. */
  readonly scaled?: string | undefined;
  /** The hours a week the team states, when the item counts on them. */
  readonly hours?: number | undefined;
  /** Its team, when that team has finished too few items to measure: how many it has. */
  readonly fresh?: { readonly scope: string; readonly n: number } | undefined;
  /** For work that gains parts: how many more its trials gained, at the median and at the 85th percentile, when any did (growth.ts). */
  readonly more?: { readonly p50: number; readonly p85: number } | undefined;
}

/** Whether a team has finished enough to draw a forecast from its own history. */
export const hasHistory = (scope: string | undefined, flow: Flow): boolean => !!scope && (flow.scope.get(scope)?.samples.length ?? 0) >= MIN_SAMPLES;

/**
 * The cycle times an item draws from, and where they come from: its team's
 * (VAN-3050), its owner's, its kind's, or all finished work. Within that group, an item with a size
 * draws from the items of its size when enough finished, and otherwise from
 * every cycle time scaled by its size's weight over the weight of the item
 * that took it (VAN-3058).
 */
export function basisOf(item: Pick<PlanItem, 'owner' | 'scope' | 'kind' | 'copied' | 'size' | 'weight'>, flow: Flow): { basis: Basis; samples: readonly number[] } | undefined {
  const owner = item.owner ? flow.owner.get(item.owner) : undefined;
  const kind = flow.kind.get(item.kind);
  const fresh = item.scope && !hasHistory(item.scope, flow) ? { fresh: { scope: item.scope, n: flow.scope.get(item.scope)?.samples.length ?? 0 } } : {};
  const team = hasHistory(item.scope, flow) ? flow.scope.get(item.scope!)! : undefined;
  const like = likeWork(item, flow);
  const picked: [Basis, Group] | undefined = team
    ? [{ group: 'scope', name: item.scope!, n: team.samples.length }, team]
    : owner && owner.samples.length >= MIN_SAMPLES
      ? [{ group: 'owner', name: item.owner!, n: owner.samples.length, ...fresh }, owner]
      : kind && kind.samples.length >= MIN_SAMPLES
        ? [{ group: 'kind', name: item.kind, n: kind.samples.length, ...fresh }, kind]
        : like.samples.length
          ? [{ group: 'all', name: 'all work', n: like.samples.length, ...fresh }, like]
          : undefined;
  if (!picked) return undefined;
  const [basis, g] = picked;
  if (!item.size) return { basis, samples: g.samples };
  const same = g.sized.filter((s) => s.size === item.size).map((s) => s.cycle);
  if (same.length >= MIN_SAMPLES) return { basis: { ...basis, n: same.length, size: item.size }, samples: same };
  if (!item.weight) return { basis, samples: g.samples };
  const scaled = g.sized.map((s) => (s.weight ? Math.round(((s.cycle * item.weight!) / s.weight) * 10) / 10 : s.cycle)).sort((a, b) => a - b);
  return { basis: { ...basis, scaled: item.size }, samples: scaled };
}

/** All finished work like an item: the hub's own, or what was copied from other trackers; every kind of both when none like it has a cycle time. */
export function likeWork(item: Pick<PlanItem, 'copied'>, flow: Flow): Group {
  const made = flow.made.get(item.copied ? 'copied' : 'own');
  return made?.samples.length ? made : flow.all;
}

/** How many items a lane works at once, measured by Little's law: finished per day times the mean cycle time, at least one. */
export function measuredLane(g: Group | undefined): number {
  if (!g || !g.samples.length) return 1;
  const mean = g.samples.reduce((s, x) => s + x, 0) / g.samples.length;
  return Math.max(1, Math.round(g.perDay * mean));
}

/**
 * The fewest days one slot of a measured lane spends on an item: the
 * lane's width over the items it finished per day. A lane rounded up to
 * one slot over cycle times near zero would otherwise finish work faster
 * than it ever has, and a chain of waits would add nothing to its first
 * link. Zero when the lane finished nothing.
 */
export function laneFloor(g: Group | undefined): number {
  if (!g || !g.done) return 0;
  return measuredLane(g) / g.perDay;
}

/** A part of a stamped plan draws from its own step's runs when enough finished; else it forecasts as any item does. */
export function stepBasis(item: Pick<PlanItem, 'step'>, steps: SimulateOptions['steps']): { basis: Basis; samples: readonly number[] } | undefined {
  const s = item.step ? steps?.get(item.step) : undefined;
  return s && s.samples.length >= STEP_MIN ? { basis: { group: 'step', name: s.key, n: s.samples.length }, samples: s.samples } : undefined;
}

/** A kind and a size, as measured hours are keyed. */
export const needKey = (kind: string, size: string): string => `${kind}|${size}`;

/** An item of a team with too little history to draw from takes the hours of its size at the pace the team states: its hours a week, over seven days. */
export function statedBasis(item: PlanItem, flow: Flow, opts: SimulateOptions): { basis: Basis; samples: readonly number[] } | undefined {
  if (!item.scope || !item.size || hasHistory(item.scope, flow)) return undefined;
  const hours = opts.hours?.get(item.scope);
  const need = opts.needs?.get(needKey(item.kind, item.size));
  if (!hours || need === undefined) return undefined;
  const n = flow.scope.get(item.scope)?.samples.length ?? 0;
  return { basis: { group: 'stated', name: item.scope, n, hours, fresh: { scope: item.scope, n } }, samples: [(need / hours) * 7] };
}
