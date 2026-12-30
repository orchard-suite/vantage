/**
 * A sprint's burndown and velocity (VAN-3044), worked out on the hub from
 * the events of its work (plan-burndown.ts). A running sprint says both in
 * one line that opens to the charts, so its work stays first on the page; a
 * finished one shows them with how it went.
 */
import { useMemo } from 'react';
import type { SprintCharts } from '../../../hub/src/tracking/plan-burndown.ts';
import { calendarDay } from '../../../hub/src/day.ts';
import type { ChartData } from '../../../render/src/chart/index.ts';
import { Chart } from '../widgets/chart.tsx';
import { Icon } from '../kit/icon.tsx';

const HEIGHT = 180;
const UNIT = { hours: 'hours, by size', items: 'items' } as const;
/** The even pace is a guide to read the line against, so it wears no series' color. */
const EVEN = 'var(--faint)';

function burndownData({ burndown: b }: SprintCharts): ChartData {
  const pace = b.days.some((d) => d.even !== null) ? { name: 'An even pace', values: [b.opened, ...b.days.map((d) => d.even)], paint: EVEN } : undefined;
  return {
    labels: ['Start', ...b.days.map((d) => calendarDay(d.day))],
    tips: ['When it started', ...b.days.map((d) => `End of ${calendarDay(d.day)}`)],
    series: [{ name: 'Work left', values: [b.opened, ...b.days.map((d) => d.left)] }],
    ...(pace ? { limits: [pace] } : {}),
  };
}

export function Charts({ c }: { readonly c: SprintCharts }) {
  const down = useMemo(() => burndownData(c), [c]);
  const v = c.velocity;
  const shipped = useMemo((): ChartData | undefined => v && { labels: v.sprints.map((s) => s.title), series: [{ name: 'Shipped', values: v.sprints.map((s) => s.shipped), paint: 'var(--group-shipped)' }], totals: true }, [v]);
  return (
    <div className={v ? 'sc' : 'sc one'}>
      <section aria-label="Burndown">
        <h4>Work left each day, in {UNIT[c.burndown.unit]}</h4>
        <Chart kind="line" data={down} height={HEIGHT} label="Work left at the end of each day" />
      </section>
      {v && shipped ? (
        <section aria-label="Velocity">
          <h4>Shipped by each sprint, in {UNIT[v.unit]}</h4>
          <Chart kind="stacked-bars" data={shipped} height={HEIGHT} label="What each finished sprint shipped" />
        </section>
      ) : null}
    </div>
  );
}

/** A running sprint's charts, folded to their one line. */
export function ChartsFold({ c }: { readonly c: SprintCharts }) {
  return (
    <details className="rq-fold sc-fold">
      <summary>
        <Icon name="right" size={12} />
        <b>Burndown</b>
        <span>{c.says}</span>
      </summary>
      <Charts c={c} />
    </details>
  );
}
