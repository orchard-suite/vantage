/**
 * How often each item of an order stopped (VAN-5041 points 6 and 11). The
 * order holds the count for each item, in its `tries` label, as
 * `KEY:n,KEY:n`. A stop counts against the item that stopped and no
 * other, so one item that keeps failing goes to its person while the
 * order's other free items start. An item's count begins again when it
 * gains something (a line met, a commit, an answer), and ends when it
 * closes.
 */
import type { ItemState } from './state.ts';

/** An item whose run stops this many times with nothing gained between goes to the person. */
export const TRIES = 2;

/** Each item's stops, by key. A label from before the count was kept for each item reads as none. */
export function triesOf(labels: ItemState['labels']): Map<string, number> {
  const v = labels['tries'];
  const out = new Map<string, number>();
  if (typeof v !== 'string') return out;
  for (const part of v.split(',')) {
    const at = part.lastIndexOf(':');
    const n = Number(part.slice(at + 1));
    if (at > 0 && Number.isInteger(n) && n > 0) out.set(part.slice(0, at).trim(), n);
  }
  return out;
}

/** The label that holds the stops; none when no item stopped. */
export function triesLabel(tries: ReadonlyMap<string, number>): string | null {
  return [...tries].filter(([, n]) => n > 0).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, n]) => `${k}:${n}`).join(',') || null;
}
