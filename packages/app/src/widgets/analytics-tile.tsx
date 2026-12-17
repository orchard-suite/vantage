/**
 * One of Analytics' numbers on a dashboard (VAN-5059 point 10): this
 * week's count at its zoom, with how it moved, linking to Analytics.
 */
import { isUnread, type AnalyticsTile, type Unread } from '../../../hub/src/web/today-model.ts';
import type { WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { Head } from './frame.tsx';
import { Missing } from './pinned.tsx';

export function TileWidget({ data, size }: { readonly data: AnalyticsTile | Unread; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="analytics" size={size} icon="chart" why={data.missing} />;
  return (
    <section className={`wg wg-ins wg-pin wg-analytics wg-${size}`} aria-label={`${data.what}, ${data.zoom}`}>
      <Head kind="analytics" size={size} icon="chart" title={data.mine ? `${data.zoom}, mine` : data.zoom} more={{ href: data.href, text: 'Analytics' }} />
      <div className="pn-stat">
        <span className="pn-n">{data.n}</span>
        <span className="pn-cap">{data.what} this week</span>
      </div>
      {data.change ? <p className={`at-change ${data.change.up ? 'up' : 'down'}`}>{data.change.text}</p> : null}
    </section>
  );
}
