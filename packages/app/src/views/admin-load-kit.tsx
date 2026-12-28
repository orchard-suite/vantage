/**
 * The small marks of the Health room (VAN-3107): the mark a check stands
 * with, a trend line of one point a day, and a number's bar.
 */
import type { CheckTone, Meter } from '../../../hub/src/web/admin-load-checks.ts';

const MARKS: Readonly<Record<CheckTone, readonly [string, string]>> = { ok: ['✓', 'Normal'], warn: ['!', 'Outside its normal'], bad: ['✕', 'Over budget'], few: ['–', 'Not judged'] };

export const Mark = ({ tone }: { readonly tone: CheckTone }) => (
  <span className={`ld-m ${tone}`} role="img" aria-label={MARKS[tone][1]}>
    {MARKS[tone][0]}
  </span>
);

const W = 96;
const H = 22;

/** A line through the values, oldest first, drawn between its own lowest and highest; a flat one runs through the middle. */
export function Spark({ values, tone }: { readonly values: readonly number[]; readonly tone: CheckTone }) {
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

export const markOf = (tone: CheckTone): string => MARKS[tone][0];

/** A number on its bar: filled as far as it goes, a line at the middle for what it is held to, and its normal range under it. Past twice what it is held to, the bar is cut. */
export function Bar({ m }: { readonly m: Meter }) {
  const b = m.bar;
  if (!b) return null;
  return (
    <span className={`ld-bar ${m.tone}`} role="img" aria-label={`${m.label} ${m.now}, ${b.budget ? 'budget' : 'leaves its normal past'} ${m.held}${m.says ? `: ${m.says}` : ''}`}>
      <span className="ld-bt">
        <i style={{ width: `${b.fill}%` }} />
      </span>
      {b.cut ? <i className="ld-bx" /> : null}
      <i className={b.budget ? 'ld-bl' : 'ld-bl own'} />
      {b.normal ? <i className="ld-bn" style={{ left: `${Math.min(97, b.normal[0])}%`, width: `${b.normal[1]}%` }} /> : null}
    </span>
  );
}

/** A work's name as a block shows it: the kind it is goes without saying under its area. */
export const shortWork = (name: string): string => name.replace(/^(?:tool|job|loop|listen):/, '');
/** A work's name as a heading shows it. */
export const saidWork = (name: string): string => name.replace(/^(tool|job|loop|listen):/, '$1: ');
