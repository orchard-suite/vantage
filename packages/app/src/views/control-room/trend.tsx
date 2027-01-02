/** How a tool did a day at a time (VAN-3225): small bars, as high as its calls, red from the foot up for what failed, with what each day came to under the pointer. */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { callsIn, daySays, failedIn, inTrouble, standSays, type Trend } from '../../../../hub/src/web/admin-pane/trend.ts';

const SIZE = { row: { w: 182, h: 34, gap: 3 }, tag: { w: 54, h: 14, gap: 1 } } as const;
/** The least a bar stands at, so one call among thousands still shows. */
const LEAST = 3;
const LEAST_FAILED = 2.5;
/** What the tip keeps from the pointer, and from the edge of the screen. */
const OFF = { x: 10, y: 34, edge: 8 } as const;
const count = (n: number): string => n.toLocaleString('en-US');

export function Bars({ t, days, size }: { readonly t: Trend; readonly days: readonly string[]; readonly size: keyof typeof SIZE }) {
  const [tip, setTip] = useState<{ readonly x: number; readonly y: number; readonly says: string }>();
  const { w, h, gap } = SIZE[size];
  const wide = (w - gap * (days.length - 1)) / days.length;
  const most = Math.max(1, ...t.map((d) => d[1]));
  const by = new Map(t.map(([day, n, failed]) => [day, { n, failed }]));
  return (
    <>
      <svg className="bars" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={t.length ? t.map(([day, n, failed]) => daySays(days[day] ?? '', n, failed)).join('. ') : 'Not used in two weeks'} onPointerLeave={() => setTip(undefined)}>
        {days.map((day, i) => {
          const { n, failed } = by.get(i) ?? { n: 0, failed: 0 };
          const x = i * (wide + gap);
          const all = n ? Math.max(LEAST, (h * n) / most) : 0;
          const red = failed ? Math.max(LEAST_FAILED, (all * failed) / n) : 0;
          const parted = red && all - red > 2 ? 1 : 0;
          return (
            <g key={day} onPointerMove={(e) => setTip({ x: e.clientX, y: e.clientY, says: daySays(day, n, failed) })}>
              <rect className="hit" x={x} y={0} width={wide + gap} height={h} />
              {n ? null : <rect className="no" x={x} y={h - 1} width={wide} height={1} />}
              {all - red > 0.5 ? <rect className="ok" x={x} y={h - all} width={wide} height={all - red - parted} rx={1} /> : null}
              {red ? <rect className="bd" x={x} y={h - red} width={wide} height={red} rx={1} /> : null}
            </g>
          );
        })}
      </svg>
      {tip
        ? createPortal(
            <span className="bars-tip" ref={(el) => void (el && (el.style.left = `${Math.min(tip.x + OFF.x, innerWidth - el.offsetWidth - OFF.edge)}px`))} style={{ top: tip.y - OFF.y }}>
              {tip.says}
            </span>,
            document.body,
          )
        : null}
    </>
  );
}

/** How it stands now, in words, and under that how much of it failed. */
export function Stand({ t, days, under }: { readonly t: Trend; readonly days: readonly string[]; /** What stands there where nothing failed. */ readonly under?: string }) {
  const bad = inTrouble(t);
  const failed = failedIn(t);
  const small = failed ? `${count(failed)} of ${count(callsIn(t))} failed` : under;
  return (
    <span className="stand">
      <b className={bad ? 'wn' : undefined}>
        {bad ? <span aria-hidden="true">⚠ </span> : null}
        {standSays(t, days)}
      </b>
      {small ? <small>{small}</small> : null}
    </span>
  );
}

export const TrendKey = () => (
  <p className="bars-key">
    <span><i className="won" />Worked</span>
    <span><i className="lost" />Failed</span>
    <span>Each tool has its own scale.</span>
  </p>
);
