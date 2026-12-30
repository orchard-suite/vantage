/**
 * A panel (VAN-5072): any source, read as the person and shaped by the hub,
 * drawn the way its view says. A grid is Orrery's own (ORC-5013); a table
 * and a list are rows that open in Orrery; a stat is one number with its
 * light and its recent shape; a gauge is that number against its most;
 * every chart kind is the chart engine's. A section is a heading across
 * the dashboard that folds what sits under it.
 */
import { useMemo } from 'react';
import type { WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { isUnread, type Unread } from '../../../hub/src/web/today-model.ts';
import { cellText, LIGHT_WORD, type Frame, type PanelData, type PanelStat } from '../../../hub/src/widgets/panel/frame.ts';
import { RANGE_WORD } from '../../../hub/src/dashboards/range.ts';
import { gauge, isChartKind, LIGHT_PAINT, seriesPaint } from '../../../render/src/chart/index.ts';
import { ChatMarkdown } from '../chat/markdown/chat-markdown.tsx';
import { EmptyState } from '../kit/empty-state.tsx';
import type { IconName } from '../kit/icon.tsx';
import { Head } from './frame.tsx';
import { Chart, SceneView } from './chart.tsx';
import { PanelGrid } from './panel-grid.tsx';
import { MeterRows, ShareBar } from './panel-meters.tsx';
import { Cell, PanelTable, Spark } from './panel-table.tsx';
import { Tooltip, TooltipPopup, TooltipTrigger } from '../chat/ui/tooltip.tsx';

/** How tall a chart draws in a panel. */
export const CHART_HEIGHT = 220;

const iconOf = (show: PanelData['show']): IconName => (isChartKind(show) ? 'chart' : show === 'stat' || show === 'headline' || show === 'gauge' ? 'target' : show === 'meters' || show === 'share' ? 'chart' : show === 'grid' || show === 'table' ? 'table' : 'list');

/** Rows as a list: each row's first value, and its second at the end of the line. */
function PanelList({ frame }: { readonly frame: Frame }) {
  const [first, second] = frame.columns;
  return (
    <ul className="pn-list">
      {frame.rows.map((r) => (
        <li key={r.key}>
          {r.href ? (
            <a href={r.href} target="_blank" rel="noreferrer">
              {cellText(r.values[0], first?.money)}
            </a>
          ) : (
            <span>{cellText(r.values[0], first?.money)}</span>
          )}
          {second ? (
            <em>
              <Cell v={r.values[1]} c={second} />
            </em>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** A number's light as its color and its word: as Orrery judged it against a budget, else as the panel's own data says; nothing where neither does. */
function LightWord({ stat }: { readonly stat: PanelStat }) {
  return stat.light ? <span className={`pn-light ${stat.light}`}>{stat.lightWord ?? LIGHT_WORD[stat.light]}</span> : null;
}

/** A number, large, with its change beside it where the panel's data gives one. */
function Figure({ stat }: { readonly stat: PanelStat }) {
  return (
    <span className="pn-nrow">
      <span className="pn-n">{stat.text}</span>
      {stat.delta ? <span className="pn-delta">{stat.delta}</span> : null}
    </span>
  );
}

/** What the panel's own data says under a number. */
const Line = ({ stat }: { readonly stat: PanelStat }) => (stat.line ? <span className="pn-line">{stat.line}</span> : null);

function Stat({ stat }: { readonly stat: PanelStat }) {
  const paint = stat.light ? LIGHT_PAINT[stat.light] : seriesPaint(0);
  return (
    <div className={`pn-stat${stat.light ? ` ${stat.light}` : ''}`}>
      <Figure stat={stat} />
      {stat.caption || stat.light ? (
        <span className="pn-cap">
          {stat.caption}
          <LightWord stat={stat} />
        </span>
      ) : null}
      <Line stat={stat} />
      {stat.spark && stat.spark.length > 1 ? (
        <span className="pn-spark">
          <Spark values={stat.spark} paint={paint} />
        </span>
      ) : null}
    </div>
  );
}

function Gauge({ stat }: { readonly stat: PanelStat }) {
  const scene = useMemo(() => gauge(stat.value ?? 0, stat.max ?? 100, stat.light ? LIGHT_PAINT[stat.light] : seriesPaint(0), stat.text, 180), [stat]);
  return (
    <div className="pn-gauge">
      <SceneView scene={scene} label={stat.text} />
      {stat.caption || stat.light ? (
        <span className="pn-cap">
          {stat.caption}
          {stat.delta ? <span className="pn-delta">{stat.delta}</span> : null}
          <LightWord stat={stat} />
        </span>
      ) : null}
      <Line stat={stat} />
    </div>
  );
}

/** The first row's numbers, each large with its light and the word for it, side by side. */
export function Headline({ stats }: { readonly stats: readonly PanelStat[] }) {
  return (
    <div className="pn-head-n">
      {stats.map((s, i) => (
        <div key={`${s.caption ?? ''}${i}`} className={`pn-stat${s.light ? ` ${s.light}` : ''}`}>
          <Figure stat={s} />
          <span className="pn-cap">
            {s.caption}
            <LightWord stat={s} />
          </span>
          <Line stat={s} />
        </div>
      ))}
    </div>
  );
}

function Body({ d }: { readonly d: PanelData }) {
  if (d.note !== undefined) return <ChatMarkdown className="pn-note" text={d.note} />;
  if (d.headline) return <Headline stats={d.headline} />;
  if (d.meters) return <MeterRows m={d.meters} />;
  if (d.share) return <ShareBar s={d.share} />;
  if (d.stat) return d.show === 'gauge' ? <Gauge stat={d.stat} /> : <Stat stat={d.stat} />;
  if (d.chart && isChartKind(d.show)) return <Chart kind={d.show} data={d.chart} height={CHART_HEIGHT} label={d.name} />;
  if (d.show === 'grid' && d.grid) return <PanelGrid grid={d.grid} {...(d.frame ? { frame: d.frame } : {})} />;
  if (!d.frame) return null;
  return d.show === 'list' ? <PanelList frame={d.frame} /> : <PanelTable frame={d.frame} wide={d.show === 'grid'} />;
}

/** The range a panel's head names, so a reader can trust it: the page's, the panel's own, or none, because it counts what holds now. */
function RangeMark({ data }: { readonly data: PanelData }) {
  if (data.hint) return <span className="wg-hint">{data.hint}</span>;
  if (data.note !== undefined) return null;
  if (data.ranged && !data.own) return <span className="wg-hint">{RANGE_WORD[data.range]}</span>;
  const own = data.ranged === true;
  const tip = own ? `This card keeps its own range, the ${RANGE_WORD[data.range].toLowerCase()}. The page range does not change it.` : 'Counts what is true right now. The page range does not change it.';
  return (
    <Tooltip>
      <TooltipTrigger render={<span className={`wg-hint pn-range${own ? ' own' : ''}`} tabIndex={0} aria-label={`${own ? RANGE_WORD[data.range] : 'Now'}. ${tip}`} />}>{own ? RANGE_WORD[data.range] : 'Now'}</TooltipTrigger>
      <TooltipPopup side="bottom">{tip}</TooltipPopup>
    </Tooltip>
  );
}

export function PanelWidget({ data, size }: { readonly data: PanelData | Unread; readonly size: WidgetSize }) {
  if (isUnread(data))
    return (
      <section className="wg pn pn-missing" aria-label="Panel">
        <Head kind="panel" size={size} icon="warn" />
        <p className="pn-why">{data.missing}</p>
      </section>
    );
  const more = data.href ? { href: data.href, text: data.href.startsWith('/') ? 'Open' : 'Open in Orrery' } : undefined;
  return (
    <section className={`wg pn pn-as-${data.show}`} aria-label={data.name}>
      <Head kind="panel" size={size} icon={iconOf(data.show)} title={data.name} more={more}>
        <RangeMark data={data} />
      </Head>
      {data.empty && !data.stat && !data.headline?.length && data.note === undefined ? <EmptyState spot="panel" size={size} /> : <Body d={data} />}
      {data.caption ? <p className="pn-foot">{data.caption}</p> : null}
    </section>
  );
}

/** A section: its title across the dashboard, a line under it, and what folds it. */
export function SectionHead({ title, subtitle, folded, fold }: { readonly title: string; readonly subtitle?: string | undefined; readonly folded: boolean; readonly fold: () => void }) {
  return (
    <header className={`db-sec${folded ? ' folded' : ''}`}>
      <button type="button" className="db-sec-t" aria-expanded={!folded} onClick={fold}>
        <span className="db-sec-chev" aria-hidden="true" />
        <h2>{title}</h2>
      </button>
      {subtitle ? <p>{subtitle}</p> : null}
    </header>
  );
}
