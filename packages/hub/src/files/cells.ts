/**
 * An Excel change as the cells it sets (VAN-5028 point 3): each cell
 * whose line changed in the text form, set through the workbook in place,
 * so it lands while the workbook is open too. A change to the sheets
 * themselves is no cell change, and saves the file instead.
 */
import { itemPath } from './address.ts';

/** One cell to set: its sheet, its reference, and what it holds now, or nothing when its line went. */
export interface CellChange {
  readonly sheet: string;
  readonly ref: string;
  readonly value?: string;
}

const CELL = /^([A-Z]{1,3}[1-9]\d{0,6}): ?(.*)$/;

/** A sheet's cells by reference, each as its text says it, a formula without the value worked out. */
function sheetsOf(text: string): Map<string, Map<string, string>> | undefined {
  const out = new Map<string, Map<string, string>>();
  let cells: Map<string, string> | undefined;
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) {
      cells = new Map();
      out.set(line.slice(3), cells);
      continue;
    }
    if (!line.trim()) continue;
    const m = CELL.exec(line);
    if (!m || !cells) return undefined;
    const v = m[2]!;
    cells.set(m[1]!, v.startsWith('=') ? v.replace(/ → .*$/, '') : v);
  }
  return out;
}

/** How many cells or lines a change moves, for the few words that say it: a line taken out and one put in its place are one. */
export function changedLines(before: string, after: string): number {
  const count = (t: string): Map<string, number> => {
    const m = new Map<string, number>();
    for (const l of t.split('\n')) if (l.trim()) m.set(l, (m.get(l) ?? 0) + 1);
    return m;
  };
  const was = count(before);
  const now = count(after);
  const over = (a: Map<string, number>, b: Map<string, number>): number => [...a].reduce((n, [l, k]) => n + Math.max(0, k - (b.get(l) ?? 0)), 0);
  return Math.max(over(was, now), over(now, was));
}

/** The cells `after` sets over `before`; none when the sheets differ or a line is no cell. */
export function cellChanges(before: string, after: string): CellChange[] | undefined {
  const was = sheetsOf(before);
  const now = sheetsOf(after);
  if (!was || !now || [...was.keys()].join('\n') !== [...now.keys()].join('\n')) return undefined;
  const out: CellChange[] = [];
  for (const [sheet, cells] of now) {
    const old = was.get(sheet)!;
    for (const [ref, v] of cells) if (old.get(ref) !== v) out.push({ sheet, ref, value: v });
    for (const ref of old.keys()) if (!cells.has(ref)) out.push({ sheet, ref });
  }
  // A shared formula's later cells read `=(shared)`: they are set in Excel, never here.
  return out.some((c) => c.value === '=(shared)') ? undefined : out;
}

/** The body that sets one cell through the workbook: a formula, a number, a truth, or words. */
export function cellBody(c: CellChange): { readonly formulas: string[][] } | { readonly values: (string | number | boolean)[][] } {
  const v = c.value;
  if (v === undefined) return { values: [['']] };
  if (v.startsWith('=')) return { formulas: [[v]] };
  if (v.startsWith("'")) return { values: [[v]] };
  if (v === 'TRUE' || v === 'FALSE') return { values: [[v === 'TRUE']] };
  if (/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(v)) return { values: [[Number(v)]] };
  return { values: [[v]] };
}

/** Where the workbook sets one cell. */
export const cellPath = (id: string, c: CellChange): string => `${itemPath(id)}/workbook/worksheets/${encodeURIComponent(c.sheet)}/range(address='${c.ref}')`;
