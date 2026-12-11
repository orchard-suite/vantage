/**
 * A goal's progress in two parts (VAN-3105, amending VAN-3085). Attributed
 * is what the record supports: on a goal with no child goals, its measure,
 * else the share of the items toward it that are done; on a parent, its
 * children and its owner's own work rolled up by share. Attested is what
 * the goal's owner adds on top, an amount in points of the way with a note
 * naming the work it covers. The total is the two added together, held at
 * the target. Everything here is arithmetic on values already read.
 */

/** A goal's two parts, each 0 to 1, held so that together they never pass 1. */
export interface Parts {
  /** What the record supports; undefined while nothing measures it. */
  readonly attributed?: number;
  /** What the owner vouches for on top, held at what is left to the target. */
  readonly attested: number;
}

/** One contributor to a parent: a child goal at its link's share, or the owner's own work at the goal's `own` share. */
export interface Slot extends Parts {
  readonly weight?: number | undefined;
}

const unit = (x: number): number => Math.min(1, Math.max(0, x));

/** The two parts held: attributed between 0 and 1, attested no more than what is left to the target. */
export function held(attributed: number | undefined, attested: number): Parts {
  const a = attributed === undefined ? undefined : unit(attributed);
  const t = Math.min(Math.max(0, attested), 1 - (a ?? 0));
  return a === undefined ? { attested: t } : { attributed: a, attested: t };
}

/** The total: the two parts added, held at the target; undefined while neither says anything. */
export function totalOf(p: Parts): number | undefined {
  return p.attributed === undefined && p.attested === 0 ? undefined : unit((p.attributed ?? 0) + p.attested);
}

/**
 * The share rule: the fraction of a parent each contributor counts for, 0
 * to 1, from the weights beside it. With none weighted, each counts the
 * same; once any is, one with no weight counts for nothing. Empty when the
 * weights sum to nothing. The rollup and a goal's line of sight both use
 * it, so what a goal carries of a parent is what the parent's rollup gives
 * it.
 */
export function fractions(weights: readonly (number | undefined)[]): number[] {
  const weighted = weights.some((w) => w !== undefined);
  const each = weights.map((w) => (weighted ? (w ?? 0) : 1));
  const sum = each.reduce((s, w) => s + w, 0);
  return sum > 0 ? each.map((w) => w / sum) : [];
}

/**
 * Contributors rolled up by share, each part on its own: each slot's
 * attributed part times its fraction of the parent, and the same for its
 * attested part. A slot nothing measures adds nothing and keeps its
 * weight, so it holds its parent down.
 */
export function rollupParts(slots: readonly Slot[]): Parts | undefined {
  const by = fractions(slots.map((s) => s.weight));
  if (!by.length) return undefined;
  let a = 0;
  let t = 0;
  let measured = false;
  slots.forEach((s, i) => {
    a += by[i]! * (s.attributed ?? 0);
    t += by[i]! * s.attested;
    measured ||= s.attributed !== undefined;
  });
  return held(measured ? a : undefined, t);
}

/** One goal's own inputs, read from its labels and what links toward it. */
export interface Own {
  /** The owner's own work from evidence: its measure's share, else its toward share. */
  readonly attributed?: number | undefined;
  /** Its attestations' points, 0 to 100. */
  readonly points: number;
  /** The owner's own share among its children, from its `own` label. */
  readonly weight?: number | undefined;
  /** Whether someone owns the goal. */
  readonly owned: boolean;
}

/** Whether a parent counts its own work beside its children: when someone owns it, or something measures it directly. */
export const hasOwnSlot = (own: Own): boolean => own.owned || own.attributed !== undefined;

/**
 * A goal's parts from its own inputs and its children's parts. A goal with
 * no children is its own work plus what its owner attests. A parent adds
 * its owner's own work as one more child, at its own share, then its
 * owner's attestations on top of the whole (VAN-3105). A parent nobody
 * owns and nothing measures directly is its children alone.
 */
export function partsOf(own: Own, children: readonly Slot[]): Parts & { readonly rolled?: Parts } {
  const extra = own.points / 100;
  if (!children.length) return held(own.attributed, extra);
  const self: Slot[] = hasOwnSlot(own) ? [{ attested: 0, ...(own.attributed !== undefined ? { attributed: own.attributed } : {}), weight: own.weight }] : [];
  const rolled = rollupParts([...self, ...children]);
  if (!rolled) return held(own.attributed, extra);
  return { ...held(rolled.attributed, rolled.attested + extra), rolled };
}

/** A goal in a tree, as the history replays it: its own inputs that do not change over time, and its children by share. */
export interface TreeNode {
  readonly id: string;
  readonly baseline: number;
  readonly target?: number | undefined;
  /** The share done of what links toward it, as it stands now. */
  readonly toward?: number | undefined;
  readonly own?: number | undefined;
  readonly owned: boolean;
  readonly children: readonly { readonly id: string; readonly weight?: number | undefined }[];
}

/** A change a history replays: a measure sets a goal's value, an attestation adds its points. */
export interface PartEvent {
  readonly id: string;
  readonly at: string;
  readonly type: 'measured' | 'attested';
  readonly value: number;
}

/** One point of a goal's history: both parts after an event in its tree. */
export interface PartsPoint extends Parts {
  readonly at: string;
}

/**
 * A goal's two parts over time, on its tree as it stands now: each measure
 * and attestation under it, oldest first, replayed into the root's parts.
 * The shares, the baselines and targets, and what links toward each goal
 * are today's, so a point says what the record held then on today's plan.
 */
export function partsHistory(root: string, nodes: ReadonlyMap<string, TreeNode>, events: readonly PartEvent[], depthMax: number): PartsPoint[] {
  const current = new Map<string, number>();
  const points = new Map<string, number>();
  const at = (id: string, depth: number, seen: ReadonlySet<string>): Parts => {
    const n = nodes.get(id);
    if (!n) return { attested: 0 };
    const value = current.get(id);
    const span = n.target === undefined ? 0 : n.target - n.baseline;
    const share = value !== undefined && span !== 0 ? unit((value - n.baseline) / span) : undefined;
    const own: Own = { attributed: share ?? n.toward, points: points.get(id) ?? 0, weight: n.own, owned: n.owned };
    const kids = depth < depthMax ? n.children.filter((c) => !seen.has(c.id)) : [];
    const below = new Set([...seen, id]);
    return partsOf(own, kids.map((c) => ({ ...at(c.id, depth + 1, below), weight: c.weight })));
  };
  const out: PartsPoint[] = [];
  for (const e of events) {
    if (e.type === 'measured') current.set(e.id, e.value);
    else points.set(e.id, Math.min(100, Math.max(0, (points.get(e.id) ?? 0) + e.value)));
    const p = at(root, 0, new Set());
    const last = out[out.length - 1];
    if (last && last.at === e.at) out.pop();
    out.push({ at: e.at, ...p });
  }
  return out;
}

/** A share as a whole percent. */
export const pct = (x: number): string => `${Math.round(x * 100)}%`;

/** The two parts in words, for a bar's label and its title. */
export const partsWords = (p: Parts): string => `${p.attributed !== undefined ? `${pct(p.attributed)} attributed` : 'nothing attributed'}, ${pct(p.attested)} attested`;
