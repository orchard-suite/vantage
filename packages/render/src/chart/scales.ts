/** The numbers of a chart: a round top for its axis, its ticks, and how a number reads on it. */

/** The least round number at or above `v`: 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, or 10 at its power of ten. */
export function niceTop(v: number): number {
  if (!(v > 0)) return 1;
  const e = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * e >= v - 1e-9) return m * e;
  return 10 * e;
}

/** Whether a step reads as a round number: 1, 2, 2.5, or 5 of a power of ten. */
const round = (step: number): boolean => {
  const m = step / 10 ** Math.floor(Math.log10(step) + 1e-9);
  return [1, 2, 2.5, 5, 10].some((r) => Math.abs(m - r) < 1e-6);
};

/** Ticks from zero to `top`, evenly, in the number of steps nearest four whose step reads as a round number. */
export function ticks(top: number): number[] {
  const n = [4, 5, 3, 6, 2].find((k) => round(top / k)) ?? 4;
  return Array.from({ length: n + 1 }, (_, i) => (top * i) / n);
}

/** A number short enough for an axis or a tip: 4.5M, 909K, 1.2K, 187, 0.38, then its unit. */
export function compact(v: number, unit = '', decimals?: number): string {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${trim(v / 1e9)}B` : a >= 1e6 ? `${trim(v / 1e6)}M` : a >= 1e4 ? `${Math.round(v / 1e3)}K` : a >= 1e3 ? `${trim(v / 1e3)}K` : decimals !== undefined ? v.toFixed(decimals) : a >= 10 || Number.isInteger(v) ? String(Math.round(v)) : trim(v, 2);
  // A word unit after a shortened number stands apart, so 1K ms never reads as one word.
  return `${s}${/[KMB]$/.test(s) && /^[a-z]/i.test(unit) ? ' ' : ''}${unit}`;
}

/** A chart's number as it reads: shortened, its prefix before and its unit after. */
export function valueText(d: { readonly unit?: string | undefined; readonly prefix?: string | undefined; readonly decimals?: number | undefined }, v: number, decimals: number | undefined = d.decimals): string {
  const text = compact(Math.abs(v), d.unit ?? '', decimals);
  return `${v < 0 ? '-' : ''}${d.prefix ?? ''}${text}`;
}

function trim(v: number, places = 1): string {
  return v.toFixed(places).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

/** Which labels of `n` an axis of `room` pixels names, about `each` pixels apart: always the first and the last, and none crowding the last. */
export function shownLabels(n: number, room: number, each: number): Set<number> {
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(room / each))));
  const out = new Set<number>();
  for (let i = 0; i < n; i += every) if (i === 0 || n - 1 - i >= every / 2) out.add(i);
  if (n) out.add(n - 1);
  return out;
}
