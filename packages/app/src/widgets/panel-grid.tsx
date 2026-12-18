/**
 * A panel's grid (ORC-5013): Orrery's own data grid from the suite's shared
 * package, mounted with the answer Orrery gave the reader, so its columns
 * scroll wide past a frozen title the way Orrery's page does. Under it, for
 * a list of one blueprint, each shown column's values share out as Orrery's
 * chips. It is read only here: the panel's owner shapes it in the builder.
 */
import { DistributionBar, QueryGrid, valueColor, type ColumnDistribution, type QueryAnswer } from '@orchard-suite/ui';
import type { Frame, PanelData } from '../../../hub/src/widgets/panel/frame.ts';
import { Cell, LitCell, litNumbers, PanelTable } from './panel-table.tsx';

/** Orrery's shaped answer, as the hub passed it through: columns and rows it can draw. */
function isAnswer(v: unknown): v is QueryAnswer {
  if (typeof v !== 'object' || v === null) return false;
  const a = v as Record<string, unknown>;
  return Array.isArray(a['columns']) && Array.isArray(a['rows']) && typeof a['kept'] === 'number';
}

/** One column's share of values, as Orrery's listing keeps it by the column's id or its field's. */
function shareOf(distribution: unknown, column: string): ColumnDistribution | undefined {
  if (typeof distribution !== 'object' || distribution === null) return undefined;
  const all = distribution as Record<string, unknown>;
  const d = all[`f:${column}`] ?? all[column];
  return typeof d === 'object' && d !== null && Array.isArray((d as Record<string, unknown>)['buckets']) ? (d as ColumnDistribution) : undefined;
}

export function PanelGrid({ grid, frame }: { readonly grid: NonNullable<PanelData['grid']>; readonly frame?: Frame }) {
  // An answer of one blueprint may leave its counts out; the grid reads them for each row's source.
  const answer = typeof grid.answer === 'object' && grid.answer !== null ? { counts: {}, ...grid.answer } : undefined;
  if (!isAnswer(answer)) return frame ? <PanelTable frame={frame} wide /> : null;
  const lit = frame ? litNumbers(frame) : new Map<number, number>();
  const hrefs = new Map((frame?.rows ?? []).flatMap((r) => (r.href ? [[r.key, r.href] as const] : [])));
  const chips = answer.columns.flatMap((c) => {
    const d = c.id === 'title' ? undefined : shareOf(grid.distribution, c.id);
    return d ? [{ id: c.id, title: c.title, d }] : [];
  });
  return (
    <>
      <div className="pn-grid">
        <QueryGrid
          answer={answer}
          label="Rows"
          rowHref={(row) => hrefs.get(row.key)}
          renderCell={(value, row, column, fallback) => {
            // A trend draws as its spark and a light as its words, as the panel's own table draws them; the rest as Orrery's grid does.
            const at = frame ? frame.columns.findIndex((f) => f.id === column.id) : -1;
            const c = frame?.columns[at];
            const li = lit.get(at);
            // A number Orrery judges against a budget wears its light beside it.
            if (c && li !== undefined && frame) return <LitCell v={value} c={c} light={{ v: row.values[li], c: frame.columns[li]! }} />;
            return c && (c.kind === 'trend' || c.kind === 'light' || c.tones) ? <Cell v={value} c={c} /> : fallback();
          }}
        />
      </div>
      {chips.length ? (
        <div className="pn-chips">
          {chips.map((c) => (
            <div key={c.id} className="pn-chip-row">
              <span>{c.title}</span>
              <DistributionBar dist={c.d} total={answer.kept} colorOf={(value) => valueColor(undefined, value)} />
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
