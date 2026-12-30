/**
 * The pictures of the Sprout section: bars across, columns by day, stacked
 * columns by week, a strip of days, and a meter. Each mark says itself on
 * hover (`data-tip`, drawn by the page) and stands in the text beside it, so
 * no color is the only word. They are boxes, not a drawing, so their words
 * keep one size at every width.
 */
import type { Part } from '../../../../hub/src/web/sprout-console/blocks.ts';

type P<K extends Part['kind']> = Extract<Part, { kind: K }>;

export const Bar = ({ p }: { readonly p: P<'bar'> }) => (
  <div className={`scn-bar${p.tone ? ` ${p.tone}` : ''}`} data-tip={`${p.label}: ${p.says}`}>
    <span>{p.label}</span>
    <span>
      <i style={{ width: `${p.pct}%` }} />
    </span>
    <span>{p.says}</span>
  </div>
);

/** A day's name without its month where the day before it said it. */
const short = (label: string, before: string | undefined): string => {
  const [month, day] = label.split(' ');
  return day && before?.startsWith(`${month} `) ? day : label;
};

export function Days({ p }: { readonly p: P<'days'> }) {
  const most = Math.max(...p.days.map((d) => d.value), 0) || 1;
  const n = p.days.length;
  return (
    <div className="scn-in">
      <div className="scn-cols" role="img" aria-label={`${p.says}. ${p.days.map((d) => `${d.label}: ${d.says}`).join(', ')}`}>
        {p.days.map((d, i) => (
          <span key={i} data-tip={`${d.label}: ${d.says}`}>
            <i className={d.bad ? 'bad' : ''} style={{ height: `${(d.value / most) * 100}%` }} />
          </span>
        ))}
        {p.mark ? (
          <em className={p.mark.at < n / 2 ? 'after' : ''} style={{ left: `${(p.mark.at / n) * 100}%` }}>
            {p.mark.says}
          </em>
        ) : null}
      </div>
      <div className="scn-labels" aria-hidden="true">
        {p.days.map((d, i) => (
          <span key={i}>{short(d.label, p.days[i - 1]?.label)}</span>
        ))}
      </div>
    </div>
  );
}

/** The fills of a stack, in the order the names come; a wave keeps its own while others come and go. */
const FILLS = ['a', 'b', 'c', 'd', 'e', 'f'] as const;
const fill = (i: number): string => FILLS[i] ?? 'g';

export function Stack({ p }: { readonly p: P<'stack'> }) {
  const all = p.bars.map((b) => b.values.reduce((s, v) => s + v, 0));
  const most = Math.max(...all, 0) || 1;
  const says = (i: number): string => `${p.bars[i]!.label}: ${p.names.map((n, k) => `${n} ${p.bars[i]!.values[k] ?? 0}`).join(', ')}${p.names.length > 1 ? `, ${all[i]} in all` : ''}`;
  return (
    <div className="scn-in">
      <div className="scn-cols tall" role="img" aria-label={`${p.says}. ${p.bars.map((_, i) => says(i)).join('. ')}`}>
        {p.bars.map((b, i) => (
          <span key={b.label} data-tip={says(i)}>
            <b>{all[i]}</b>
            <span style={{ height: `${(all[i]! / most) * 100}%` }}>
              {b.values.map((v, k) => (v ? <i key={k} className={fill(k)} style={{ flexGrow: v }} /> : null))}
            </span>
          </span>
        ))}
      </div>
      <div className="scn-labels" aria-hidden="true">
        {p.bars.map((b, i) => (
          <span key={b.label}>{short(b.label, p.bars[i - 1]?.label)}</span>
        ))}
      </div>
      <div className="scn-legend">
        {p.names.map((n, k) => (
          <span key={n}>
            <i className={fill(k)} />
            {n}
          </span>
        ))}
      </div>
    </div>
  );
}

export const Strip = ({ p }: { readonly p: P<'strip'> }) => (
  <div className="scn-strip">
    <span>{p.label}</span>
    <div role="img" aria-label={`${p.label}: ${p.says}. ${p.days.filter((d) => d.tone === 'warn' || d.tone === 'bad').map((d) => d.says).join('. ')}`}>
      {p.days.map((d, i) => (
        <i key={i} className={d.tone} data-tip={d.says} />
      ))}
    </div>
    <span>{p.says}</span>
  </div>
);

export const StripLegend = () => (
  <div className="scn-legend in">
    <span>
      <i className="ok" />
      Fine
    </span>
    <span>
      <i className="warn" />
      Slow for a while
    </span>
    <span>
      <i className="bad" />
      In trouble
    </span>
  </div>
);

export const Meter = ({ p }: { readonly p: P<'meter'> }) => (
  <div className="scn-in scn-stack">
    <div className="scn-meter" role="img" aria-label={p.parts.map((x) => `${x.name}: ${Math.round(x.pct)}%`).join(', ')}>
      {p.parts.map((x) => (
        <i key={x.name} className={x.fill} style={{ width: `${Math.min(100, x.pct)}%` }} data-tip={`${x.name}: ${Math.round(x.pct)}%`} />
      ))}
    </div>
    {p.legend ? (
      <div className="scn-legend">
        {p.parts.map((x) => (
          <span key={x.name}>
            <i className={x.fill} />
            {x.name}
          </span>
        ))}
      </div>
    ) : null}
    {p.says ? <span className="scn-quiet">{p.says}</span> : null}
  </div>
);
