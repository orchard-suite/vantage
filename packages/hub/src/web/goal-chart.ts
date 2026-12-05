/**
 * A goal's two parts over time as one chart's shapes (VAN-3105), worked
 * out once for the hub's pages and the app: the attributed part fills from
 * the floor and the attested part stacks on it in its own shade, as steps,
 * so the top edge is the total. The target is the line across the top.
 * Pure: it imports nothing a browser cannot run.
 */
import { partsWords, pct, totalOf, type PartsPoint } from '../tracking/goal-parts.ts';

export const CHART_W = 560;
export const CHART_H = 160;
export const CHART_PAD = 28;

export interface ChartDot {
  readonly cx: string;
  readonly cy: string;
  readonly title: string;
}

/** Everything the chart draws, in its own units. */
export interface GoalChart {
  readonly words: string;
  readonly right: number;
  /** The target line's height and the floor's. */
  readonly top: string;
  readonly floor: string;
  readonly attributed: string;
  readonly attested: string;
  readonly dots: readonly ChartDot[];
  readonly first: string;
  /** The last day, when it is not the first. */
  readonly last?: string;
}

/** The chart of a goal's history; nothing while it has none. */
export function goalChart(history: readonly PartsPoint[]): GoalChart | undefined {
  if (!history.length) return undefined;
  const t0 = Date.parse(history[0]!.at);
  const t1 = Math.max(Date.parse(history[history.length - 1]!.at), t0 + 1);
  const x = (at: string): number => CHART_PAD + ((Date.parse(at) - t0) / (t1 - t0)) * (CHART_W - 2 * CHART_PAD);
  const y = (v: number): number => CHART_H - CHART_PAD - v * (CHART_H - 2 * CHART_PAD);
  const right = CHART_W - CHART_PAD;
  // A band between a lower and an upper edge, each a step line across time.
  const band = (lo: (p: PartsPoint) => number, hi: (p: PartsPoint) => number): string => {
    let top = `M${x(history[0]!.at).toFixed(1)},${y(hi(history[0]!)).toFixed(1)}`;
    for (const p of history.slice(1)) top += ` H${x(p.at).toFixed(1)} V${y(hi(p)).toFixed(1)}`;
    top += ` H${right.toFixed(1)}`;
    const back = [...history].reverse();
    let bottom = ` V${y(lo(back[0]!)).toFixed(1)}`;
    for (let i = 0; i < back.length; i++) {
      bottom += ` H${x(back[i]!.at).toFixed(1)}`;
      if (back[i + 1]) bottom += ` V${y(lo(back[i + 1]!)).toFixed(1)}`;
    }
    return `${top}${bottom} Z`;
  };
  const a = (p: PartsPoint): number => p.attributed ?? 0;
  const total = (p: PartsPoint): number => totalOf(p) ?? 0;
  const first = history[0]!.at.slice(0, 10);
  const lastPoint = history[history.length - 1]!;
  const last = lastPoint.at.slice(0, 10);
  return {
    words: `${history.length} change${history.length === 1 ? '' : 's'} from ${first} to ${last}, now ${pct(total(lastPoint))}: ${partsWords(lastPoint)}`,
    right,
    top: y(1).toFixed(1),
    floor: y(0).toFixed(1),
    attributed: band(() => 0, a),
    attested: band(a, total),
    dots: history.map((p) => ({ cx: x(p.at).toFixed(1), cy: y(total(p)).toFixed(1), title: `${p.at.slice(0, 10)}: ${pct(total(p))}, ${partsWords(p)}` })),
    first,
    ...(last !== first ? { last } : {}),
  };
}
