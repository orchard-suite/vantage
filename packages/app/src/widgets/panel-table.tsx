/** A panel's rows as a table (VAN-5072): its first column opens each row's thing in Orrery, a trend shows its newest points, and a light its color. */
import { useMemo } from 'react';
import { cellText, isLinkCell, isTrend, LIGHT_WORD, lightOf, type Frame, type FrameColumn } from '../../../hub/src/widgets/panel/frame.ts';
import { seriesPaint, spark } from '../../../render/src/chart/index.ts';
import { SceneView } from './chart.tsx';

/** A trend's newest points as a small line, for a table's cell. */
export function Spark({ values, paint = seriesPaint(0) }: { readonly values: readonly (number | null)[]; readonly paint?: string }) {
  const s = useMemo(() => spark(values, 64, 18, paint), [values, paint]);
  return <SceneView scene={s} label="recent values" />;
}

export function Cell({ v, c }: { readonly v: unknown; readonly c: FrameColumn }) {
  const light = c.kind === 'light' ? lightOf(v) : undefined;
  if (light) return <span className={`pn-light ${light}`}>{LIGHT_WORD[light]}</span>;
  // The column a panel's view names as its light: a value its tones name wears that tone's dot beside its words.
  const tone = c.tones?.[cellText(v, c.money) || 'None'];
  if (tone) return <span className={`pn-light ${tone}`}>{cellText(v, c.money)}</span>;
  if (isTrend(v))
    return (
      <span className="pn-trend">
        <Spark values={v.points.slice(-24).map((p) => p.value)} />
        {cellText(v, c.money)}
      </span>
    );
  // An item, or the items linked to it, each opens its page.
  if (isLinkCell(v)) return <a href={v.href}>{v.title}</a>;
  if (Array.isArray(v) && v.length && v.every(isLinkCell))
    return (
      <>
        {v.map((l, i) => (
          <span key={l.href}>
            {i ? ', ' : ''}
            <a href={l.href}>{l.title}</a>
          </span>
        ))}
      </>
    );
  return <>{cellText(v, c.money)}</>;
}

const numeric = (c: FrameColumn): boolean => c.kind === 'number' || c.kind === 'trend' || c.money !== undefined;

/** Each number column that a light judges, with that light's column: the light draws beside its number, never in a column of its own. */
export function litNumbers(frame: Pick<Frame, 'columns'>): ReadonlyMap<number, number> {
  const lit = new Map<number, number>();
  frame.columns.forEach((c, i) => {
    if (c.kind !== 'light' || c.lights === undefined) return;
    const n = frame.columns.findIndex((x) => x.id === c.lights);
    if (n >= 0) lit.set(n, i);
  });
  return lit;
}

/** A number and, where Orrery judges it against a budget, its light beside it. */
export function LitCell({ v, c, light }: { readonly v: unknown; readonly c: FrameColumn; readonly light?: { readonly v: unknown; readonly c: FrameColumn } | undefined }) {
  const word = light ? lightOf(light.v) : undefined;
  if (!word) return <Cell v={v} c={c} />;
  return (
    <span className="pn-tl">
      <Cell v={v} c={c} />
      <span className={`pn-light ${word}`}>{LIGHT_WORD[word]}</span>
    </span>
  );
}

/** Rows as a table, its first column opening each row's thing. */
export function PanelTable({ frame, wide }: { readonly frame: Frame; readonly wide?: boolean }) {
  const lit = litNumbers(frame);
  const drawn = new Set(lit.values());
  const shown = frame.columns.map((c, i) => ({ c, i })).filter(({ i }) => !drawn.has(i));
  return (
    <div className={`pn-table${wide ? ' wide' : ''}`}>
      <table>
        <thead>
          <tr>
            {shown.map(({ c }) => (
              <th key={c.id} className={numeric(c) ? 'n' : undefined}>
                {c.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {frame.rows.map((r) => (
            <tr key={r.key}>
              {shown.map(({ c, i }) => {
                const li = lit.get(i);
                const light = li === undefined ? undefined : { v: r.values[li], c: frame.columns[li]! };
                return (
                  <td key={c.id} className={numeric(c) ? 'n' : undefined}>
                    {i === 0 && r.href && !isLinkCell(r.values[i]) ? (
                      <a href={r.href} target="_blank" rel="noreferrer">
                        <LitCell v={r.values[i]} c={c} light={light} />
                      </a>
                    ) : (
                      <LitCell v={r.values[i]} c={c} light={light} />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

