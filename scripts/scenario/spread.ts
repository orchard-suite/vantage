/**
 * Draws from a census's spread (census.ts SPREADS), so a made-up hub is as
 * uneven as the hub it was counted from: a few items with long histories,
 * a few people holding most of the work, a few parents with many parts.
 * A draw is the same for the same place every time, so a fill plans and
 * writes the same hub.
 */
import type { Spread } from '../../packages/hub/src/load/census.ts';

/** The spread's quantiles as points on its curve, from the smallest share to the whole. */
const points = (s: Spread): readonly (readonly [number, number])[] => [
  [0, s.p10],
  [0.1, s.p10],
  [0.5, s.p50],
  [0.9, s.p90],
  [0.99, s.p99],
  [1, s.max],
];

/** The value at share `u` (0 to 1) of the spread, read off the line between its quantiles. */
export function valueAt(s: Spread, u: number): number {
  const p = points(s);
  for (let k = 1; k < p.length; k++) {
    const [u0, v0] = p[k - 1]!;
    const [u1, v1] = p[k]!;
    if (u <= u1) return u1 === u0 ? v1 : v0 + ((v1 - v0) * (u - u0)) / (u1 - u0);
  }
  return s.max;
}

/** The spread's mean, the area under its curve. */
export function meanOf(s: Spread): number {
  const p = points(s);
  let area = 0;
  for (let k = 1; k < p.length; k++) area += ((p[k]![0] - p[k - 1]![0]) * (p[k]![1] + p[k - 1]![1])) / 2;
  return area;
}

/** A share from 0 to 1 for place `i`, mixed with `salt` so two measures of one place differ. */
export function shareOf(i: number, salt: number): number {
  let h = (Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca77)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}

/** A pick among `weights` for share `u`, each in proportion to its weight. */
export function pick(weights: readonly number[], u: number): number {
  const total = weights.reduce((n, w) => n + w, 0);
  if (total <= 0) return Math.min(weights.length - 1, Math.floor(u * weights.length));
  let at = u * total;
  for (let k = 0; k < weights.length; k++) if ((at -= weights[k]!) < 0) return k;
  return weights.length - 1;
}

/** Weights for `n` places, from the lightest to the heaviest, as uneven as the spread. */
export const weightsOf = (s: Spread, n: number): number[] => Array.from({ length: n }, (_, k) => Math.max(0, valueAt(s, (k + 0.5) / n)));
