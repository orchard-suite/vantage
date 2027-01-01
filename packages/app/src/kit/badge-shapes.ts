/**
 * The geometry of a badge (VAN-5102), on a 120 square: the outlines that
 * say how it was earned, and the contour lines each part of the guide has
 * its own of. Worked out once, from a seed, so a badge looks the same
 * everywhere and every time.
 */
import { ACROSS, PARTS, type Part } from '../../../hub/src/badges/catalog.ts';

/** A part's name in a token and in an id: `--bd-<key>` is its light, `--bd-<key>-2` its dark. */
export const PART_KEY: Readonly<Record<Part, string>> = {
  'Start here': 'start',
  'Your day': 'day',
  'Write and share': 'write',
  'Track work': 'work',
  'Plan and run a program': 'plan',
  'Service desk': 'desk',
  Decide: 'decide',
  'Work with agents': 'agents',
  'Your account': 'account',
  'For admins': 'admin',
  [ACROSS]: 'across',
};
export const ALL_PARTS: readonly Part[] = [...PARTS, ACROSS];

const C = 60;
const TURN = Math.PI * 2;
const at = (t: number, r: number, down = 0): [number, number] => [C + Math.cos(t) * r, C + down + Math.sin(t) * r];
const xy = ([x, y]: readonly [number, number]): string => `${x.toFixed(1)} ${y.toFixed(1)}`;

function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Eight lines of a hill, seen from above. */
function contour(seed: number): string {
  const r = random(seed);
  const cx = 38 + r() * 44;
  const cy = 34 + r() * 46;
  const ph = [r() * TURN, r() * TURN, r() * TURN] as const;
  const am = [0.16 + r() * 0.1, 0.08 + r() * 0.06, 0.04 + r() * 0.03] as const;
  const N = 20;
  const mid = (a: readonly [number, number], b: readonly [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let d = '';
  for (let k = 1; k <= 8; k++) {
    const pts = Array.from({ length: N }, (_, i): [number, number] => {
      const t = (i / N) * TURN;
      const m = 1 + am[0] * Math.sin(2 * t + ph[0] + k * 0.12) + am[1] * Math.sin(3 * t + ph[1] - k * 0.15) + am[2] * Math.sin(5 * t + ph[2]);
      return [cx + Math.cos(t) * k * 9 * m, cy + Math.sin(t) * k * 9 * m];
    });
    d += `M${xy(mid(pts[N - 1]!, pts[0]!))}`;
    pts.forEach((p, i) => (d += `Q${xy(p)} ${xy(mid(p, pts[(i + 1) % N]!))}`));
    d += 'Z';
  }
  return d;
}

/** A shape of `n` sides with its corners eased. */
function eased(r: number, n: number, down = 0): string {
  const p = Array.from({ length: n }, (_, i) => at(-Math.PI / 2 + (i * TURN) / n, r, down));
  const K = 0.14;
  const toward = (a: readonly [number, number], b: readonly [number, number]): [number, number] => [a[0] + (b[0] - a[0]) * K, a[1] + (b[1] - a[1]) * K];
  return `${p.map((q, i) => `${i ? 'L' : 'M'}${xy(toward(q, p[(i + n - 1) % n]!))}Q${xy(q)} ${xy(toward(q, p[(i + 1) % n]!))}`).join('')}Z`;
}
const octagon = (r: number): string => `M${Array.from({ length: 8 }, (_, i) => xy(at(Math.PI / 8 + (i * Math.PI) / 4, r))).join('L')}Z`;
const lobes = (n: number, r: number, lobe: number): string => `${Array.from({ length: n }, (_, i) => `${i ? '' : `M${xy(at(0, r))}`}A${lobe} ${lobe} 0 0 1 ${xy(at(((i + 1) / n) * TURN, r))}`).join('')}Z`;
const starred = (n: number, out: number, dip: number): string => `M${Array.from({ length: n * 2 }, (_, i) => xy(at(-Math.PI / 2 + (i * Math.PI) / n, i % 2 ? dip : out))).join('L')}Z`;
const circle = (r: number): string => `M${C - r} ${C}a${r} ${r} 0 1 1 ${r * 2} 0a${r} ${r} 0 1 1 ${-r * 2} 0Z`;

/** Each outline: its edge, the inner ring, the enamel, and where its dots sit. */
export const SHAPES = {
  disc: { edge: circle(55), ring: circle(41.5), face: circle(38.5), dots: 108.8 },
  seal: { edge: lobes(26, 53, 6.6), ring: circle(41.5), face: circle(38.5), dots: 108.8 },
  star: { edge: starred(8, 59, 42), ring: circle(41.5), face: circle(38.5), dots: 108.8 },
  hex: { edge: eased(57, 6), ring: eased(47, 6), face: eased(43, 6), dots: 106.2 },
  pent: { edge: eased(60, 5, 3), ring: eased(49, 5, 3), face: eased(45, 5, 3), dots: 103.6 },
  oct: { edge: octagon(60), ring: octagon(48), face: octagon(43), dots: 109.2 },
} as const;

/** The crest, for the founding badge alone. */
export const CREST = {
  edge: 'M60 5C75 14 92 17 108 16 111 58 98 94 60 115 22 94 9 58 12 16 28 17 45 14 60 5Z',
  ring: 'M60 15C73 22 86 25 99.5 24.5 101 59 90 87 60 104.5 30 87 19 59 20.5 24.5 34 25 47 22 60 15Z',
  face: 'M60 19.5C72 26 84 28.5 95.8 28.3 96.5 59 86.5 84 60 100 33.5 84 23.5 59 24.2 28.3 36 28.5 48 26 60 19.5Z',
  flag: 'M47 80V39M47 41c9-5 16 4 27-1v21c-11 5-18-4-27 1',
} as const;

/** The seed of each part's lines. A part keeps its seed, so a new part never redraws the badges people hold. */
const SEEDS: Readonly<Record<Part, number>> = { 'Start here': 11, 'Your day': 18, 'Write and share': 25, 'Track work': 32, 'Plan and run a program': 39, Decide: 46, 'Work with agents': 53, 'Your account': 60, 'For admins': 67, [ACROSS]: 74, 'Service desk': 81 };
/** Each part's contour lines. */
export const contours = (): readonly { readonly key: string; readonly d: string }[] => ALL_PARTS.map((p) => ({ key: PART_KEY[p], d: contour(SEEDS[p]) }));

/** How far a badge's contour lines are turned, so two of one part differ. */
export const tiltOf = (id: string): number => Math.round((([...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7) >>> 0) % 360) / 30) * 30;

/** The points of a five-pointed star: the ones prestige gives. */
export const starAt = (x: number, y: number, r: number): string => `M${Array.from({ length: 10 }, (_, i) => { const t = -Math.PI / 2 + (i * Math.PI) / 5; const k = i % 2 ? r * 0.42 : r; return `${(x + Math.cos(t) * k).toFixed(1)} ${(y + Math.sin(t) * k).toFixed(1)}`; }).join('L')}Z`;
