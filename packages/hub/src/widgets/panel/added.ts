/**
 * A panel that adds rows up asks Orrery to add them (VAN-5072). A number's
 * total, and a chart of names (a slice, a bar, a series for each value),
 * are worked out by Orrery over every row its source matches, so a count
 * of thirteen thousand deploys is never the count of the rows a panel
 * holds. Orrery answers each group with its count and its totals; this
 * turns them into a frame of one row for each group, and the view it is
 * shaped by, which then has nothing left to add. A chart along a date
 * field still reads rows, the newest first: Orrery groups a date by its
 * exact moment, never by its day.
 */
import { z } from 'zod';
import type { Frame, FrameColumn, Money } from './frame.ts';
import { isChartKind } from '@vantage/render/chart';
import { meansOf } from './meanings.ts';
import { ysOf } from './names.ts';
import type { PanelView } from './spec.ts';

/** How Orrery adds a column up: the panel's totals it knows, every one but `last`. */
type OrreryTotal = 'count' | 'sum' | 'avg' | 'min' | 'max';

/** What a panel asks Orrery to add up: the columns it groups by, outermost first, and each number column's total. */
export interface AddUp {
  readonly group: readonly string[];
  readonly totals: Readonly<Record<string, OrreryTotal>>;
  /** The view's target column, added up as its most in each group beside the totals, and drawn as a line, never a series. */
  readonly target?: string;
}

/** What Orrery is asked to add up for a view, or undefined when the view reads rows; `dated` says whether a column is a date or a time. */
export function addUpOf(v: PanelView, dated: (column: string) => boolean): AddUp | undefined {
  if (v.total === 'last') return undefined;
  const ys = ysOf(v);
  if (v.show === 'stat' || v.show === 'gauge') {
    if (v.total === 'count') return { group: [], totals: {} };
    return v.total && ys.length ? { group: [], totals: { [ys[0]!]: v.total } } : undefined;
  }
  if (!isChartKind(v.show) || v.x === undefined || dated(v.x)) return undefined;
  const group = [v.x, ...(v.split ? [v.split] : [])];
  const target = v.target !== undefined ? { target: v.target } : {};
  if (v.total === 'count' || (!ys.length && v.total === undefined)) return { group, totals: {}, ...target };
  if (!ys.length) return undefined;
  const total = v.total ?? 'sum';
  // Each series is one y, unless a split names them; then only the first y is drawn.
  return { group, totals: Object.fromEntries((v.split ? ys.slice(0, 1) : ys).filter((y) => y !== v.target).map((y) => [y, total])), ...target };
}

/** What Orrery is asked to total: each number's total, and the target's most. */
export const totalsOf = (add: AddUp): Readonly<Record<string, OrreryTotal>> => ({ ...add.totals, ...(add.target !== undefined ? { [add.target]: 'max' as const } : {}) });

interface Group {
  readonly value: string | null;
  readonly count: number;
  readonly totals?: Readonly<Record<string, unknown>> | undefined;
  readonly groups?: readonly Group[] | undefined;
}
const GroupSchema: z.ZodType<Group> = z.lazy(() => z.object({ value: z.string().nullable(), count: z.number(), totals: z.record(z.string(), z.unknown()).optional(), groups: z.array(GroupSchema).optional() }).loose());
const AddedSchema = z
  .object({
    columns: z.array(z.object({ id: z.string(), title: z.string(), kind: z.string().optional(), format: z.object({ kind: z.literal('currency'), currency: z.string(), minor: z.boolean().optional() }).optional().catch(undefined), colors: z.record(z.string(), z.string()).optional().catch(undefined) }).loose()),
    kept: z.number(),
    groups: z.array(GroupSchema).optional(),
    totals: z.record(z.string(), z.unknown()).optional(),
  })
  .loose();

/** The column a count lands in. */
const ROWS: FrameColumn = { id: 'rows', title: 'Rows', kind: 'number' };

/** Orrery's added-up answer as a frame of one row for each group, or one row for a number, and the view that shapes it without adding again. */
export function addedFrame(answer: unknown, add: AddUp, v: PanelView): { readonly frame: Frame; readonly view: PanelView } {
  const a = AddedSchema.parse(answer);
  const col = (id: string): FrameColumn => {
    const c = a.columns.find((x) => x.id === id);
    return c ? { id: c.id, title: c.title, ...(c.kind ? { kind: c.kind } : {}), ...(c.format ? { money: c.format as Money } : {}), ...meansOf(c.colors) } : { id, title: id };
  };
  const sums = Object.keys(add.totals);
  const counted = !sums.length;
  const numbers = counted ? [ROWS] : sums.map(col);
  const target = add.target !== undefined ? [col(add.target)] : [];
  const pick = (count: number, totals: Group['totals']): unknown[] => [...(counted ? [count] : sums.map((s) => totals?.[s] ?? null)), ...target.map((t) => totals?.[t.id] ?? null)];
  if (!add.group.length) {
    // One number: what Orrery added up over every row; its one value adds up to itself under the view's own total, which names it.
    const { total: _added, x: _x, ...rest } = v;
    return { frame: { columns: numbers, rows: [{ key: 'all', values: pick(a.kept, a.totals) }], kept: a.kept }, view: { ...rest, y: numbers[0]!.id, ...(counted || !v.total ? {} : { total: v.total }) } };
  }
  const rows: Frame['rows'][number][] = [];
  const walk = (groups: readonly Group[], path: readonly (string | null)[]): void => {
    for (const g of groups) {
      const at = [...path, g.value];
      if (at.length < add.group.length && g.groups?.length) walk(g.groups, at);
      else rows.push({ key: JSON.stringify(at), values: [...at, ...pick(g.count, g.totals)] });
    }
  };
  walk(a.groups ?? [], []);
  // Each group is one row, so adding its one value up as a sum leaves it as Orrery gave it.
  return { frame: { columns: [...add.group.map(col), ...numbers, ...target], rows, kept: rows.length }, view: { ...v, y: counted ? ROWS.id : sums.length === 1 ? sums[0]! : sums, total: 'sum' } };
}
