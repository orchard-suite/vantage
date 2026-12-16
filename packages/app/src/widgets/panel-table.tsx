/** A panel's rows as a table (VAN-5072): its first column opens each row's thing in Orrery, a trend shows its newest points, and a light its color. */
import { useMemo } from 'react';
import { cellText, isTrend, LIGHT_WORD, lightOf, type Frame, type FrameColumn } from '../../../hub/src/widgets/panel/frame.ts';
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
  if (isTrend(v))
    return (
      <span className="pn-trend">
        <Spark values={v.points.slice(-24).map((p) => p.value)} />
        {cellText(v, c.money)}
      </span>
    );
  return <>{cellText(v, c.money)}</>;
}

const numeric = (c: FrameColumn): boolean => c.kind === 'number' || c.kind === 'trend' || c.money !== undefined;

/** Rows as a table, its first column opening each row's thing. */
export function PanelTable({ frame, wide }: { readonly frame: Frame; readonly wide?: boolean }) {
  return (
    <div className={`pn-table${wide ? ' wide' : ''}`}>
      <table>
        <thead>
          <tr>
            {frame.columns.map((c) => (
              <th key={c.id} className={numeric(c) ? 'n' : undefined}>
                {c.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {frame.rows.map((r) => (
            <tr key={r.key}>
              {frame.columns.map((c, i) => (
                <td key={c.id} className={numeric(c) ? 'n' : undefined}>
                  {i === 0 && r.href ? (
                    <a href={r.href} target="_blank" rel="noreferrer">
                      <Cell v={r.values[i]} c={c} />
                    </a>
                  ) : (
                    <Cell v={r.values[i]} c={c} />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

