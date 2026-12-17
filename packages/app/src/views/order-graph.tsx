/**
 * The graph that heads an order's page: how many agents worked its goals
 * over time, from when it was written to now, with a mark where each goal
 * reached the state it stands in, and the quiet stretch since the last run
 * named for what it waits on. An open order's line runs on past now,
 * dashed. Drawn from the page model's spans alone (order-activity.ts).
 */
import { useEffect, useRef, useState } from 'react';
import type { OrderPage } from '../../../hub/src/web/order-page.ts';

/** The width it draws at before it has measured its box. */
const WIDE = 960;
/** Room at the left edge, so a mark at the very start is not cut. */
const PAD = 10;
const H = 200;
const BASE = 150;
const TOP = 34;
/** Where now sits on an open order's graph: the rest is what comes next. */
const NOW_AT = 0.88;
const HOUR = 3_600_000;

/** A span of time as hours and minutes. */
export function spanText(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} m`;
  const h = Math.floor(m / 60);
  return m % 60 && h < 10 ? `${h} h ${m % 60} m` : `${h} h`;
}

/** How many agents ran at each change, oldest first, from the spans. */
function steps(p: Pick<OrderPage, 'spans'>): { readonly t: number; readonly n: number }[] {
  const ev = p.spans.flatMap((s) => [{ t: Date.parse(s.from), d: 1 }, { t: Date.parse(s.to), d: -1 }]).sort((a, b) => a.t - b.t || a.d - b.d);
  let n = 0;
  return ev.map((e) => ({ t: e.t, n: (n += e.d) }));
}

const dayWord = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const startWord = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric' });

export function OrderGraph({ p, waiting }: { readonly p: OrderPage; readonly waiting: string | undefined }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(WIDE);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const seen = new ResizeObserver(([e]) => e && setW(Math.round(e.contentRect.width)));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  // A narrow graph spends less of itself on what comes next.
  const nowAt = W < 600 ? 0.8 : NOW_AT;
  const open = p.at === 'open' || p.at === 'held';
  const t0 = Date.parse(p.start);
  const t1 = Math.max(Date.parse(p.now), t0 + HOUR);
  const right = open ? W * nowAt : W - 20;
  const x = (t: number): number => PAD + ((t - t0) / (t1 - t0)) * (right - PAD);
  const st = steps(p);
  const most = Math.max(1, ...st.map((s) => s.n));
  const y = (n: number): number => BASE - (n / most) * (BASE - TOP);
  const at = (t: number): number => st.filter((s) => s.t <= t).at(-1)?.n ?? 0;
  let d = `M${PAD},${BASE}`;
  let was = 0;
  for (const s of st) {
    if (s.n === was) continue;
    const sx = x(s.t);
    d += ` L${sx.toFixed(1)},${y(was).toFixed(1)} C${(sx + 3).toFixed(1)},${y(was).toFixed(1)} ${(sx + 3).toFixed(1)},${y(s.n).toFixed(1)} ${(sx + 6).toFixed(1)},${y(s.n).toFixed(1)}`;
    was = s.n;
  }
  d += ` L${right.toFixed(1)},${y(was).toFixed(1)}`;
  const area = `${d} L${right.toFixed(1)},${BASE + 10} L${PAD},${BASE + 10}Z`;
  const lastEnd = st.at(-1)?.t ?? t0;
  const quietFrom = x(lastEnd) + 10;
  const showQuiet = p.quiet !== undefined && waiting && right - quietFrom > 180;
  const days: { readonly x: number; readonly text: string }[] = [];
  for (let t = new Date(t0).setHours(24, 0, 0, 0); t < t1; t += 24 * HOUR) days.push({ x: x(t), text: dayWord.format(t) });
  return (
    <div className="oc-graph" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Agents at work on its goals, from ${startWord.format(t0)} to now`}>
        <defs>
          <linearGradient id="oc-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="oc-fill-top" />
            <stop offset="1" className="oc-fill-end" />
          </linearGradient>
        </defs>
        <g className="oc-rules">
          <line x1="0" x2={W} y1={BASE} y2={BASE} />
          <line x1="0" x2={W} y1={TOP} y2={TOP} />
        </g>
        <path d={area} fill="url(#oc-fill)" />
        <path d={d} className="oc-line" />
        {open ? <line className="oc-next" x1={right} x2={W} y1={y(was)} y2={y(was)} /> : null}
        {showQuiet ? (
          <g className="oc-quiet">
            <rect x={quietFrom} y={BASE - 12} width={right - quietFrom - 8} height="24" rx="12" />
            <text x={(quietFrom + right - 8) / 2} y={BASE + 4} textAnchor="middle">
              {`${waiting} · ${spanText(p.quiet ?? 0)}`}
            </text>
          </g>
        ) : null}
        {p.marks.map((m, i) => {
          const mx = x(Date.parse(m.at));
          const my = y(at(Date.parse(m.at)));
          const lift = i % 2 ? 30 : 14;
          const anchor = mx < 80 ? 'start' : mx > right - 80 ? 'end' : 'middle';
          return (
            <g key={`${m.n}-${m.at}`} className="oc-mark">
              <circle cx={mx} cy={my} r="6" />
              <text x={anchor === 'start' ? mx - 6 : anchor === 'end' ? mx - 10 : mx} y={Math.max(14, my - lift)} textAnchor={anchor}>{`Goal ${m.n} ${m.to.toLowerCase()}`}</text>
            </g>
          );
        })}
        {open ? (
          <g className="oc-now">
            <line x1={right} x2={right} y1="12" y2={BASE + 18} />
            <rect x={right - 23} y={BASE + 22} width="46" height="22" rx="11" />
            <text x={right} y={BASE + 37} textAnchor="middle">
              Now
            </text>
          </g>
        ) : null}
        <g className="oc-axis">
          <text x={PAD} y={BASE + 37}>
            {startWord.format(t0)}
          </text>
          {days.filter((dd) => dd.x > 70 && Math.abs(dd.x - right) > 40).map((dd) => (
            <text key={dd.x} x={dd.x} y={BASE + 37}>
              {dd.text}
            </text>
          ))}
          <text x={W - 4} y={TOP - 6} textAnchor="end">
            {most === 1 ? '1 agent' : `${most} agents`}
          </text>
        </g>
      </svg>
    </div>
  );
}
