/**
 * The small marks of the Health room (VAN-3107): the mark a check stands
 * with, and a trend line of one point a day.
 */
import type { Tone } from '../../../hub/src/web/health.ts';

const MARKS: Readonly<Record<Tone, readonly [string, string]>> = { ok: ['✓', 'Normal'], warn: ['!', 'Outside its normal'], bad: ['✕', 'Over budget'] };

export const Mark = ({ tone }: { readonly tone: Tone }) => (
  <span className={`ld-m ${tone}`} role="img" aria-label={MARKS[tone][1]}>
    {MARKS[tone][0]}
  </span>
);

const W = 96;
const H = 22;

/** A line through the values, oldest first, drawn between its own lowest and highest; a flat one runs through the middle. */
export function Spark({ values, tone }: { readonly values: readonly number[]; readonly tone: Tone }) {
  if (values.length < 2) return <svg className="ld-sp" width={W} height={H} aria-hidden="true" />;
  const lo = Math.min(...values);
  const range = Math.max(...values) - lo;
  const y = (v: number): number => (range ? H - 2 - ((v - lo) / range) * (H - 4) : H / 2);
  return (
    <svg className={`ld-sp ${tone}`} viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      <polyline points={values.map((v, i) => `${((i * W) / (values.length - 1)).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} />
    </svg>
  );
}

/** A work's name as a block shows it: the kind it is goes without saying under its area. */
export const shortWork = (name: string): string => name.replace(/^(?:tool|job|loop|listen):/, '');
/** A work's name as a heading shows it. */
export const saidWork = (name: string): string => name.replace(/^(tool|job|loop|listen):/, '$1: ');
