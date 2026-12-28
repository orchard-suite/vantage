/**
 * An Excel file as text (VAN-5028 point 2). Each sheet starts `## <name>`,
 * and each cell that holds something is a line `A1: <value>`: a number as
 * it is, TRUE or FALSE, a formula from `=` with the value Excel last worked
 * out after ` → `, and words as they are. Words that would read as one of
 * the others start with `'`; a line break in them reads `\n`. A formula
 * Excel shares from another cell reads `=(shared)`.
 *
 * A write sets each sheet's cells against the old: a cell whose line is the
 * same is untouched, a changed one keeps its look and takes the new value,
 * a new one is placed in its row, and one whose line is gone keeps its look
 * and loses its value. Sheets are added, renamed, and taken out in Excel.
 * After any change Excel works every formula out again when it opens the
 * file. Only the sheets changed and the workbook's settings are rewritten.
 */
import { OfficeError, attr, escapeXml, partText, partsOf, rezip, spans, splice, unescapeXml, type Parts, type Span } from './ooxml.ts';

const BOOK = 'xl/workbook.xml';
const ARROW = ' → ';
const SHARED = '=(shared)';

interface Sheet {
  readonly name: string;
  readonly path: string;
  readonly xml: string;
  readonly cells: ReadonlyMap<string, Cell>;
  readonly data: Span | undefined;
}

interface Cell {
  readonly ref: string;
  readonly span: Span;
  /** The cell as its line says it, after `A1: `. */
  readonly value: string;
  readonly formula: boolean;
  readonly row: number;
  readonly col: number;
}

export interface ExcelSheet {
  readonly name: string;
  readonly range: string;
  readonly cells: number;
  readonly formulas: number;
}

export interface ExcelText {
  readonly text: string;
  readonly outline: { readonly sheets: readonly ExcelSheet[] };
}

/** A1 as its row and its column, both from 1. */
function place(ref: string): { row: number; col: number } {
  const m = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(ref);
  if (!m) throw new OfficeError(`${ref} is not a cell: name one as a column and a row, such as B7`);
  let col = 0;
  for (const ch of m[1]!) col = col * 26 + ch.charCodeAt(0) - 64;
  return { row: Number(m[2]), col };
}

const NUMBER = /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
/** Words as their line shows them: marked when they would read as something else. */
export const words = (s: string): string => {
  const shown = s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
  return NUMBER.test(s) || /^(TRUE|FALSE)$/.test(s) || /^[='#]/.test(s) || s !== s.trim() || s === '' ? `'${shown}` : shown;
};
const unwords = (s: string): string => s.replace(/\\(\\|n)/g, (_, c: string) => (c === 'n' ? '\n' : '\\'));

function sharedStrings(parts: Parts): string[] {
  const xml = partText(parts, 'xl/sharedStrings.xml') ?? '';
  return spans(xml, 'si').map((s) => {
    let si = xml.slice(s.start, s.end);
    for (const p of spans(si, 'rPh').reverse()) si = si.slice(0, p.start) + si.slice(p.end);
    return [...si.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => unescapeXml(m[1]!)).join('');
  });
}

function cellValue(el: string, strings: readonly string[]): { value: string; formula: boolean } | undefined {
  const tag = el.slice(0, el.indexOf('>') + 1);
  const t = attr(tag, 't') ?? 'n';
  const v = /<v>([^<]*)<\/v>/.exec(el)?.[1];
  const shown = v === undefined ? undefined : t === 's' ? words(strings[Number(v)] ?? '') : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : t === 'str' ? words(unescapeXml(v)) : unescapeXml(v);
  const f = /<f(\s[^>]*)?(?:\/>|>([^<]*)<\/f>)/.exec(el);
  if (f) {
    const text = f[2] ? `=${unescapeXml(f[2])}` : SHARED;
    return { value: shown === undefined ? text : `${text}${ARROW}${shown}`, formula: true };
  }
  if (t === 'inlineStr') return { value: words([...el.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => unescapeXml(m[1]!)).join('')), formula: false };
  return shown === undefined ? undefined : { value: shown, formula: false };
}

/** The parts that name a workbook's sheets, which every read of one takes first. */
export const EXCEL_LIST: ReadonlySet<string> = new Set([BOOK, 'xl/_rels/workbook.xml.rels']);

/** Each sheet that holds cells, in order, and the part it is written in; a chart sheet or a dialog sheet holds none. */
export function sheetPaths(parts: Parts): { readonly name: string; readonly path: string }[] {
  const book = partText(parts, BOOK) ?? '';
  const rels = partText(parts, 'xl/_rels/workbook.xml.rels') ?? '';
  const target = new Map([...rels.matchAll(/<Relationship\s[^>]*>/g)].map((m) => [attr(m[0], 'Id') ?? '', attr(m[0], 'Target') ?? '']));
  return [...book.matchAll(/<sheet\s[^>]*>/g)].flatMap((m) => {
    const t = target.get(attr(m[0], 'r:id') ?? '') ?? '';
    const path = t.startsWith('/') ? t.slice(1) : `xl/${t}`;
    return path.includes('worksheets/') ? [{ name: attr(m[0], 'name') ?? '', path }] : [];
  });
}

/** A block of one sheet, `Sales!A1:H500`, as its name and its corners. */
interface Block {
  readonly sheet: string;
  readonly from: { readonly row: number; readonly col: number };
  readonly to: { readonly row: number; readonly col: number };
}

/** A sheet's name, or a block of one, as its address names it; none for anything else. */
export function blockOf(named: string): Block | undefined {
  const m = /^(.+)!([A-Z]{1,3}[1-9]\d{0,6}):([A-Z]{1,3}[1-9]\d{0,6})$/.exec(named);
  return m ? { sheet: m[1]!, from: place(m[2]!), to: place(m[3]!) } : undefined;
}

/** Where the rows of a block lie in a sheet's cells, found without reading the cells around them. */
function rowsOf(xml: string, data: Span, block: Block): Span {
  const at = (n: number, from: number): number => {
    const row = /<row\s[^>]*?\br="(\d+)"/g;
    row.lastIndex = from;
    for (let m = row.exec(xml); m && m.index < data.end; m = row.exec(xml)) if (Number(m[1]) >= n) return m.index;
    return data.end;
  };
  const start = at(block.from.row, data.start + 1);
  return { start, end: at(block.to.row + 1, start) };
}

function sheetsOf(parts: Parts, block?: Block): Sheet[] {
  const strings = sharedStrings(parts);
  return sheetPaths(parts).flatMap(({ name, path }) => {
    const xml = partText(parts, path);
    if (!xml || (block && name !== block.sheet)) return [];
    // The cells lie between the one pair of tags, so their ends are found, never read for.
    const data = spans(xml, 'sheetData')[0];
    const cells = new Map<string, Cell>();
    const rows = data && block ? rowsOf(xml, data, block) : data ? { start: data.start + 1, end: data.end } : undefined;
    for (const c of rows ? spans(xml, 'c', rows.start, rows.end) : []) {
      const el = xml.slice(c.start, c.end);
      const ref = attr(el.slice(0, el.indexOf('>') + 1), 'r');
      const v = ref ? cellValue(el, strings) : undefined;
      if (!ref || !v) continue;
      const at = place(ref);
      if (block && (at.col < block.from.col || at.col > block.to.col)) continue;
      cells.set(ref, { ref, span: c, ...v, ...at });
    }
    return [{ name, path, xml, cells, data }];
  });
}

const colName = (col: number): string => (col > 26 ? colName(Math.floor((col - 1) / 26)) : '') + String.fromCharCode(65 + ((col - 1) % 26));

/** An Excel file's text and its outline; with `named`, of a block of one sheet alone, under the name it was asked by. */
export function excelText(bytes: Uint8Array, named?: string): ExcelText {
  const block = named === undefined ? undefined : blockOf(named);
  const sheets = sheetsOf(partsOf(bytes, 'Excel', BOOK), block).map((s) => (block ? { ...s, name: named! } : s));
  const text = sheets.map((s) => [`## ${s.name}`, ...[...s.cells.values()].map((c) => `${c.ref}: ${c.value}`)].join('\n')).join('\n\n');
  return {
    text,
    outline: {
      sheets: sheets.map((s) => {
        const cells = [...s.cells.values()];
        // One pass, never a spread: a big sheet holds more cells than a call takes arguments.
        const box = cells.reduce((b, c) => ({ left: Math.min(b.left, c.col), top: Math.min(b.top, c.row), right: Math.max(b.right, c.col), bottom: Math.max(b.bottom, c.row) }), { left: Infinity, top: Infinity, right: 0, bottom: 0 });
        const range = cells.length ? `${colName(box.left)}${box.top}:${colName(box.right)}${box.bottom}` : '';
        return { name: s.name, range, cells: cells.length, formulas: cells.filter((c) => c.formula).length };
      }),
    },
  };
}

/** The text read back: each sheet's cells by their address. */
function parseText(text: string): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  let sheet: Map<string, string> | undefined;
  text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .forEach((line, i) => {
      if (!line.trim()) return;
      const h = /^## (.+)$/.exec(line);
      if (h) {
        if (out.has(h[1]!)) throw new OfficeError(`line ${i + 1}: the sheet ${h[1]} is named twice`);
        out.set(h[1]!, (sheet = new Map()));
        return;
      }
      const m = /^([A-Z]{1,3}[1-9]\d{0,6}): ?(.*)$/.exec(line);
      if (!m || !sheet) throw new OfficeError(`line ${i + 1} is neither a sheet (## Name) nor a cell (A1: value): ${line.slice(0, 60)}`);
      if (sheet.has(m[1]!)) throw new OfficeError(`line ${i + 1}: ${m[1]} is given twice`);
      sheet.set(m[1]!, m[2]!);
    });
  return out;
}

/** The new cell, in the look of the old one. */
function cellXml(ref: string, value: string, old: string | undefined): { xml: string; formula: boolean } {
  const style = old ? attr(old.slice(0, old.indexOf('>') + 1), 's') : undefined;
  const open = (t?: string): string => `<c r="${ref}"${style ? ` s="${escapeXml(style)}"` : ''}${t ? ` t="${t}"` : ''}>`;
  if (value.startsWith('=')) {
    const f = value.split(ARROW)[0]!.slice(1);
    if (value.startsWith(SHARED)) throw new OfficeError(`${ref}: a shared formula is written out in full, such as =B2*2`);
    return { xml: `${open()}<f>${escapeXml(f)}</f></c>`, formula: true };
  }
  if (NUMBER.test(value)) return { xml: `${open()}<v>${value}</v></c>`, formula: false };
  if (value === 'TRUE' || value === 'FALSE') return { xml: `${open('b')}<v>${value === 'TRUE' ? 1 : 0}</v></c>`, formula: false };
  const text = unwords(value.startsWith("'") ? value.slice(1) : value);
  return { xml: `${open('inlineStr')}<is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`, formula: false };
}

/** The cell with its value gone and its look kept. */
const emptied = (el: string): string => {
  const tag = el.slice(0, el.indexOf('>') + 1).replace(/\/?>$/, '').replace(/\st="[^"]*"/, '');
  return `${tag}/>`;
};

function writeSheet(s: Sheet, now: ReadonlyMap<string, string>): { xml: string; formulas: boolean } | undefined {
  const edits: { span: Span; with: string }[] = [];
  let formulas = false;
  for (const [ref, c] of s.cells) {
    const v = now.get(ref);
    if (v === c.value) continue;
    const el = s.xml.slice(c.span.start, c.span.end);
    if (v === undefined) edits.push({ span: c.span, with: emptied(el) });
    else {
      const made = cellXml(ref, v, el);
      edits.push({ span: c.span, with: made.xml });
      if (made.formula !== c.formula) formulas = true;
    }
    if (c.formula && v === undefined) formulas = true;
  }
  const added = [...now].filter(([ref]) => !s.cells.has(ref)).map(([ref, v]) => ({ ref, v, ...place(ref) }));
  if (added.length && !s.data) throw new OfficeError(`the sheet ${s.name} has no cells to add to`);
  if (!edits.length && !added.length) return undefined;
  let xml = splice(s.xml, edits);
  if (!added.length) return { xml, formulas };
  // New cells: placed in their rows, in column order, as a cell with no value would be.
  const data = spans(xml, 'sheetData')[0]!;
  const rows = spans(xml, 'row', data.start + 1, data.end).map((r) => ({ span: r, n: Number(attr(xml.slice(r.start, xml.indexOf('>', r.start) + 1), 'r')) }));
  const placed: { span: Span; with: string }[] = [];
  const byRow = new Map<number, typeof added>();
  for (const a of added) byRow.set(a.row, [...(byRow.get(a.row) ?? []), a]);
  for (const [n, cells] of [...byRow].sort(([x], [y]) => x - y)) {
    cells.sort((x, y) => x.col - y.col);
    const row = rows.find((r) => r.n === n);
    const made = cells.map((c) => {
      const old = row ? spans(xml, 'c', row.span.start + 1, row.span.end).map((sp) => xml.slice(sp.start, sp.end)).find((e) => attr(e.slice(0, e.indexOf('>') + 1), 'r') === c.ref) : undefined;
      const m = cellXml(c.ref, c.v, old);
      if (m.formula) formulas = true;
      return { ...c, xml: m.xml, old };
    });
    if (!row) {
      const after = rows.filter((r) => r.n < n).at(-1);
      const at = after ? after.span.end : xml.indexOf('>', data.start) + 1;
      placed.push({ span: { start: at, end: at }, with: `<row r="${n}">${made.map((c) => c.xml).join('')}</row>` });
      continue;
    }
    const rowXml = xml.slice(row.span.start, row.span.end);
    if (rowXml.endsWith('/>')) {
      placed.push({ span: row.span, with: `${rowXml.slice(0, -2).replace(/\sspans="[^"]*"/, '')}>${made.map((c) => c.xml).join('')}</row>` });
      continue;
    }
    const inRow = spans(xml, 'c', row.span.start + 1, row.span.end).map((sp) => ({ sp, col: place(attr(xml.slice(sp.start, xml.indexOf('>', sp.start) + 1), 'r') ?? 'A1').col }));
    for (const c of made) {
      const same = inRow.find((x) => x.col === c.col);
      if (same) placed.push({ span: same.sp, with: c.xml });
      else {
        const next = inRow.find((x) => x.col > c.col);
        const at = next ? next.sp.start : row.span.end - '</row>'.length;
        placed.push({ span: { start: at, end: at }, with: c.xml });
      }
    }
    // The row's span hint may no longer hold its cells.
    const tagEnd = xml.indexOf('>', row.span.start) + 1;
    const tag = xml.slice(row.span.start, tagEnd);
    if (/\sspans="/.test(tag)) placed.push({ span: { start: row.span.start, end: tagEnd }, with: tag.replace(/\sspans="[^"]*"/, '') });
  }
  // Inserts at one place keep the order they were made in.
  const merged = new Map<string, { span: Span; with: string }>();
  for (const p of placed) {
    const key = `${p.span.start}:${p.span.end}`;
    const was = merged.get(key);
    merged.set(key, was && p.span.start === p.span.end ? { span: p.span, with: was.with + p.with } : p);
  }
  xml = splice(xml, [...merged.values()]);
  return { xml, formulas };
}

/** The workbook with Excel told to work every formula out when it opens. */
function recalc(book: string): string {
  const calc = /<calcPr\b[^>]*\/?>/.exec(book);
  if (calc) return book.replace(calc[0], /fullCalcOnLoad="/.test(calc[0]) ? calc[0].replace(/fullCalcOnLoad="[^"]*"/, 'fullCalcOnLoad="1"') : calc[0].replace(/^<calcPr/, '<calcPr fullCalcOnLoad="1"'));
  const before = /<(oleSize|customWorkbookViews|pivotCaches|smartTagPr|smartTagTypes|webPublishing|fileRecoveryPr|webPublishObjects|extLst)\b|<\/workbook>/.exec(book)!;
  return `${book.slice(0, before.index)}<calcPr fullCalcOnLoad="1"/>${book.slice(before.index)}`;
}

/**
 * The Excel file with its cells set to `text`, or the same bytes when the
 * text says what the file says. A change it cannot make is refused whole.
 */
export function writeExcel(bytes: Uint8Array, text: string): Uint8Array {
  const parts = partsOf(bytes, 'Excel', BOOK);
  const sheets = sheetsOf(parts);
  const now = parseText(text);
  const names = sheets.map((s) => s.name);
  if (names.join('\n') !== [...now.keys()].join('\n')) throw new OfficeError(`the sheets must stay as they are, in order (${names.join(', ')}): add, rename, move, or take out sheets in Excel`);
  const changed: Record<string, string | null> = {};
  let formulas = false;
  for (const s of sheets) {
    const w = writeSheet(s, now.get(s.name)!);
    if (!w) continue;
    changed[s.path] = w.xml;
    formulas ||= w.formulas;
  }
  if (!Object.keys(changed).length) return bytes;
  changed[BOOK] = recalc(partText(parts, BOOK)!);
  // The order Excel works formulas out in names cells; once formulas come or go it is dropped, and Excel makes it again.
  if (formulas && parts['xl/calcChain.xml']) {
    changed['xl/calcChain.xml'] = null;
    const rels = partText(parts, 'xl/_rels/workbook.xml.rels')!;
    changed['xl/_rels/workbook.xml.rels'] = rels.replace(/<Relationship\s[^>]*calcChain[^>]*\/>/, '');
    const types = partText(parts, '[Content_Types].xml')!;
    changed['[Content_Types].xml'] = types.replace(/<Override\s[^>]*\/xl\/calcChain\.xml[^>]*\/>/, '');
  }
  return rezip(parts, changed);
}
