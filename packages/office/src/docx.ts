/**
 * A Word file as text (VAN-5028 point 2). Each paragraph is a line: a
 * heading starts with `#` marks for its level, a list item with `- `
 * indented two spaces a level, and a table is one `| a | b |` line a row.
 * A line break inside a paragraph reads `<br>`, a tab is a tab, and a
 * paragraph that holds a picture or a text box ends `{picture}`. A plain
 * paragraph that would read as one of those starts with `\`.
 *
 * A write sets the new lines against the old. A line kept leaves its
 * paragraph untouched, formatting and all. A changed line keeps its
 * paragraph's settings and the first run's look, and gives it the new words.
 * A new line takes the settings of the nearest paragraph of its kind. Only
 * `word/document.xml` is rewritten; every other part goes back as it was.
 */
import { OfficeError, escapeXml, lineEdits, partText, partsOf, rezip, spans, splice, unescapeXml, attr, type Parts, type Span } from './ooxml.ts';

const MAIN = 'word/document.xml';
const PICTURE = ' {picture}';
const BR = '<br>';

/** What a paragraph line is. */
type Kind = { readonly is: 'plain' } | { readonly is: 'heading'; readonly level: number } | { readonly is: 'list'; readonly level: number };

interface Para {
  readonly span: Span;
  readonly kind: Kind;
  readonly text: string;
  readonly picture: boolean;
}

type Block = ({ readonly type: 'p' } & Para) | { readonly type: 'row'; readonly table: number; readonly span: Span; readonly cells: readonly (readonly Para[])[]; readonly nested: boolean };

/** One heading in the outline, at its line. */
export interface WordHeading {
  readonly level: number;
  readonly text: string;
  readonly line: number;
}

export interface WordOutline {
  readonly headings: readonly WordHeading[];
  readonly paragraphs: number;
  readonly tables: number;
  readonly pictures: number;
  readonly words: number;
}

export interface WordText {
  readonly text: string;
  readonly outline: WordOutline;
}

interface Doc {
  readonly parts: Parts;
  readonly xml: string;
  readonly blocks: readonly Block[];
  readonly tables: readonly Span[];
  readonly headingStyle: ReadonlyMap<string, number>;
  readonly listStyles: ReadonlySet<string>;
}

/** Heading levels and list styles by style id, from the styles part. */
function styles(parts: Parts): { headingStyle: Map<string, number>; listStyles: Set<string> } {
  const headingStyle = new Map<string, number>();
  const listStyles = new Set<string>();
  const xml = partText(parts, 'word/styles.xml') ?? '';
  for (const s of spans(xml, 'w:style')) {
    const el = xml.slice(s.start, s.end);
    const id = attr(el.slice(0, el.indexOf('>') + 1), 'w:styleId');
    const name = /<w:name w:val="([^"]*)"/.exec(el)?.[1]?.toLowerCase() ?? '';
    if (!id) continue;
    const h = /^heading ([1-9])$/.exec(name);
    if (h) headingStyle.set(id, Number(h[1]));
    else if (name === 'title') headingStyle.set(id, 1);
    else if (/^list (bullet|number)/.test(name) || /<w:numPr>/.test(el)) listStyles.add(id);
  }
  return { headingStyle, listStyles };
}

/** The paragraph's text, with what nests inside it (a text box, a fallback picture) left out. */
function paraText(xml: string, span: Span): { text: string; picture: boolean } {
  let inner = xml.slice(span.start, span.end);
  const picture = /<w:(drawing|pict|object)[\s>]|<w:txbxContent/.test(inner);
  for (const tag of ['w:txbxContent', 'mc:Fallback', 'w:pPr']) for (const s of spans(inner, tag).reverse()) inner = inner.slice(0, s.start) + inner.slice(s.end);
  let text = '';
  for (const m of inner.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)(\s[^>]*)?\/>/g)) {
    if (m[1] !== undefined) text += unescapeXml(m[1]);
    else if (m[2] === 'tab') text += '\t';
    else if (!/w:type="page"/.test(m[3] ?? '')) text += BR;
  }
  return { text, picture };
}

function kindOf(xml: string, span: Span, d: Pick<Doc, 'headingStyle' | 'listStyles'>): Kind {
  const pPr = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(xml.slice(span.start, span.end))?.[0] ?? '';
  const style = /<w:pStyle w:val="([^"]*)"/.exec(pPr)?.[1] ?? '';
  const heading = d.headingStyle.get(style);
  if (heading) return { is: 'heading', level: heading };
  const ilvl = /<w:numPr>[\s\S]*?<w:ilvl w:val="(\d+)"/.exec(pPr)?.[1];
  if (/<w:numPr>/.test(pPr) || d.listStyles.has(style)) return { is: 'list', level: Number(ilvl ?? 0) };
  return { is: 'plain' };
}

function read(bytes: Uint8Array): Doc {
  const parts = partsOf(bytes, 'Word', MAIN);
  const xml = partText(parts, MAIN)!;
  const body = spans(xml, 'w:body')[0];
  if (!body) throw new OfficeError('this Word file has no body');
  const st = styles(parts);
  const para = (s: Span): Para => ({ span: s, kind: kindOf(xml, s, st), ...paraText(xml, s) });
  const tables = spans(xml, 'w:tbl', body.start + 1, body.end);
  const inTable = (s: Span): boolean => tables.some((t) => s.start > t.start && s.end <= t.end);
  const blocks: Block[] = spans(xml, 'w:p', body.start + 1, body.end)
    .filter((s) => !inTable(s))
    .map((s) => ({ type: 'p' as const, ...para(s) }));
  tables.forEach((t, table) => {
    for (const r of spans(xml, 'w:tr', t.start + 1, t.end)) {
      const cells = spans(xml, 'w:tc', r.start + 1, r.end);
      const nested = cells.some((c) => spans(xml, 'w:tbl', c.start + 1, c.end).length > 0);
      blocks.push({ type: 'row', table, span: r, nested, cells: cells.map((c) => spans(xml, 'w:p', c.start + 1, c.end).map(para)) });
    }
  });
  blocks.sort((a, b) => a.span.start - b.span.start);
  return { parts, xml, blocks, tables, ...st };
}

const cellText = (c: readonly Para[]): string => c.map((p) => p.text + (p.picture ? PICTURE : '')).join(BR).replace(/\|/g, '\\|');

function lineOf(b: Block): string {
  if (b.type === 'row') return `| ${b.cells.map(cellText).join(' | ')} |`;
  const text = b.text + (b.picture ? PICTURE : '');
  if (b.kind.is === 'heading') return `${'#'.repeat(b.kind.level)} ${text}`;
  if (b.kind.is === 'list') return `${'  '.repeat(b.kind.level)}- ${text}`;
  return /^(\s*- |#{1,9} |\||\\)/.test(text) ? `\\${text}` : text;
}

/** A Word file's text and its outline. */
export function wordText(bytes: Uint8Array): WordText {
  const d = read(bytes);
  const lines = d.blocks.map(lineOf);
  const headings: WordHeading[] = [];
  d.blocks.forEach((b, i) => b.type === 'p' && b.kind.is === 'heading' && headings.push({ level: b.kind.level, text: b.text, line: i + 1 }));
  const all = d.blocks.flatMap((b) => (b.type === 'p' ? [b] : b.cells.flat()));
  return {
    text: lines.join('\n'),
    outline: { headings, paragraphs: d.blocks.filter((b) => b.type === 'p').length, tables: d.tables.length, pictures: all.filter((p) => p.picture).length, words: all.reduce((n, p) => n + (p.text.replace(/<br>/g, ' ').match(/\S+/g)?.length ?? 0), 0) },
  };
}

/** A line read back: a row's cells, or a paragraph's kind and words. */
type ParaLine = { readonly kind: Kind; readonly text: string };
type Line = { readonly row: readonly string[] } | ParaLine;

function parseLine(line: string): Line {
  if (line.startsWith('|')) {
    const inner = line.replace(/^\|\s?/, '').replace(/\s?\|\s*$/, '');
    return { row: inner.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|')) };
  }
  const h = /^(#{1,9}) (.*)$/.exec(line);
  if (h) return { kind: { is: 'heading', level: h[1]!.length }, text: h[2]! };
  const l = /^((?: {2})*)- (.*)$/.exec(line);
  if (l) return { kind: { is: 'list', level: l[1]!.length / 2 }, text: l[2]! };
  return { kind: { is: 'plain' }, text: line.startsWith('\\') ? line.slice(1) : line };
}

const sameKind = (a: Kind, b: Kind): boolean => a.is === b.is && (a.is === 'plain' || (b.is !== 'plain' && a.level === b.level));

/** The runs for new words, in the look of the first run that held words. */
function runs(xml: string, span: Span, text: string): string {
  const inner = xml.slice(span.start, span.end);
  const rPr = /<w:r(?:\s[^>]*)?>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)?\s*<w:t[\s>]/.exec(inner)?.[1] ?? '';
  return text
    .split(BR)
    .map((part) => part.split('\t').map((t) => (t ? `<w:t xml:space="preserve">${escapeXml(t)}</w:t>` : '')).join('<w:tab/>'))
    .map((body) => `<w:r>${rPr}${body}</w:r>`)
    .join(`<w:r>${rPr}<w:br/></w:r>`);
}

/** The paragraph again with new words: its start tag and settings kept, its runs replaced. `pPr` replaces its settings when given. */
function rewritePara(d: Doc, p: Para, text: string, pPr?: string): string {
  if (p.picture) throw new OfficeError(`a paragraph that holds a picture keeps its words here: change "${p.text.slice(0, 60)}" in Word`);
  const el = d.xml.slice(p.span.start, p.span.end);
  const startTag = /^<w:p(?:\s[^>]*)?>/.exec(el)?.[0] ?? '<w:p>';
  const own = /<w:pPr>[\s\S]*?<\/w:pPr>|<w:pPr\/>/.exec(el)?.[0] ?? '';
  if (pPr !== undefined && own.includes('<w:sectPr')) throw new OfficeError(`"${p.text.slice(0, 60)}" ends a section, so it keeps its kind here: change it in Word`);
  // Bookmarks and comment ranges stay; the runs that held the old words go.
  let rest = el.slice(startTag.length, el.length - '</w:p>'.length).replace(own, '');
  for (const tag of ['w:hyperlink', 'w:ins', 'w:del', 'w:smartTag', 'w:fldSimple', 'w:sdt', 'w:r', 'w:proofErr']) for (const s of spans(rest, tag).reverse()) rest = rest.slice(0, s.start) + rest.slice(s.end);
  return `${startTag}${pPr ?? own}${rest}${text ? runs(d.xml, p.span, text) : ''}</w:p>`;
}

/** The settings a new paragraph of a kind takes: the nearest paragraph's of that kind, or the plainest that says it. */
function pPrFor(d: Doc, kind: Kind, near: number): string {
  const paras = d.blocks.flatMap((b, i) => (b.type === 'p' && sameKind(b.kind, kind) ? [{ i, b }] : []));
  paras.sort((x, y) => Math.abs(x.i - near) - Math.abs(y.i - near));
  const like = paras[0]?.b;
  if (like) return /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(d.xml.slice(like.span.start, like.span.end))?.[0] ?? '';
  if (kind.is === 'plain') return '';
  if (kind.is === 'heading') {
    const id = [...d.headingStyle].find(([, level]) => level === kind.level)?.[0] ?? `Heading${kind.level}`;
    return `<w:pPr><w:pStyle w:val="${escapeXml(id)}"/></w:pPr>`;
  }
  const list = [...d.listStyles][0];
  if (!list) throw new OfficeError('this file has no list yet: start the first list in Word');
  return `<w:pPr><w:pStyle w:val="${escapeXml(list)}"/></w:pPr>`;
}

function newPara(d: Doc, line: ParaLine, near: number): string {
  const pPr = pPrFor(d, line.kind, near);
  // A new paragraph takes the look of the nearest paragraph's words.
  const like = d.blocks[Math.min(Math.max(near, 0), d.blocks.length - 1)];
  const span = like?.type === 'p' ? like.span : { start: 0, end: 0 };
  return `<w:p>${pPr}${line.text ? runs(d.xml, span, line.text) : ''}</w:p>`;
}

function rewriteRow(d: Doc, row: Extract<Block, { type: 'row' }>, cells: readonly string[]): string {
  if (row.nested) throw new OfficeError('a row that holds a table inside a cell keeps its words here: change it in Word');
  if (cells.length !== row.cells.length) throw new OfficeError(`a row of this table has ${row.cells.length} cells, not ${cells.length}: add or take out columns in Word`);
  const edits: { span: Span; with: string }[] = [];
  row.cells.forEach((paras, i) => {
    if (cellText(paras).replace(/\\\|/g, '|') === cells[i]) return;
    const [first, ...rest] = paras;
    if (!first) throw new OfficeError('a table cell with no paragraph cannot take words here');
    edits.push({ span: first.span, with: rewritePara(d, first, cells[i]!) });
    for (const p of rest) edits.push({ span: p.span, with: '' });
  });
  const shift = row.span.start;
  return splice(
    d.xml.slice(row.span.start, row.span.end),
    edits.map((e) => ({ span: { start: e.span.start - shift, end: e.span.end - shift }, with: e.with })),
  );
}

/**
 * The Word file with its text set to `text`, or the same bytes when the
 * text says what the file says. A change it cannot make is refused whole.
 */
export function writeWord(bytes: Uint8Array, text: string): Uint8Array {
  const d = read(bytes);
  const before = d.blocks.map(lineOf);
  const after = text.replace(/\r\n/g, '\n').split('\n');
  if (before.join('\n') === after.join('\n')) return bytes;
  const replace: { span: Span; with: string }[] = [];
  const inserts = new Map<number, string[]>();
  const insert = (at: number, xml: string): void => void inserts.set(at, [...(inserts.get(at) ?? []), xml]);
  const dropped = new Map<number, number>();
  let last = -1;
  for (const e of lineEdits(before, after)) {
    if (e.kind === 'keep') {
      last = e.was;
      continue;
    }
    if (e.kind === 'drop') {
      const b = d.blocks[e.was]!;
      if (b.type === 'p' && /<w:pPr>[\s\S]*?<w:sectPr[\s\S]*?<\/w:pPr>/.test(d.xml.slice(b.span.start, b.span.end))) throw new OfficeError(`"${b.text.slice(0, 60)}" ends a section, so it stays: take sections out in Word`);
      if (b.type === 'row') dropped.set(b.table, (dropped.get(b.table) ?? 0) + 1);
      replace.push({ span: b.span, with: '' });
      continue;
    }
    const line = parseLine(e.line);
    if (e.kind === 'change') {
      last = e.was;
      const b = d.blocks[e.was]!;
      if (b.type === 'row' && 'row' in line) replace.push({ span: b.span, with: rewriteRow(d, b, line.row) });
      else if (b.type === 'p' && 'kind' in line) replace.push({ span: b.span, with: rewritePara(d, b, line.text, sameKind(b.kind, line.kind) ? undefined : pPrFor(d, line.kind, e.was)) });
      else throw new OfficeError(`line ${e.was + 1} turns ${b.type === 'row' ? 'a table row into a paragraph' : 'a paragraph into a table row'}: tables are made and taken apart in Word`);
      continue;
    }
    // An added line goes after the last line kept or changed.
    const prev = last >= 0 ? d.blocks[last] : undefined;
    const next = d.blocks[last + 1];
    const at = prev ? prev.span.end : (d.blocks[0]?.span.start ?? 0);
    if ('row' in line) {
      const like = prev?.type === 'row' ? prev : next?.type === 'row' ? next : undefined;
      if (!like) throw new OfficeError(`"${e.line.slice(0, 60)}" is a table row with no table beside it: make a table in Word first`);
      insert(prev?.type === 'row' ? at : like.span.start, rewriteRow(d, like, line.row));
    } else {
      if (prev?.type === 'row' && next?.type === 'row' && next.table === prev.table) throw new OfficeError(`"${e.line.slice(0, 60)}" falls between two rows of a table: a paragraph goes before or after the table`);
      const where = prev?.type === 'row' ? d.tables[prev.table]!.end : at;
      insert(where, newPara(d, line, last));
    }
  }
  // A table that loses every row goes whole.
  for (const [table, n] of dropped) {
    if (n !== d.blocks.filter((b) => b.type === 'row' && b.table === table).length) continue;
    const t = d.tables[table]!;
    for (let k = replace.length - 1; k >= 0; k--) if (replace[k]!.span.start >= t.start && replace[k]!.span.end <= t.end) replace.splice(k, 1);
    replace.push({ span: t, with: '' });
  }
  const edits = [...replace, ...[...inserts].map(([at, xml]) => ({ span: { start: at, end: at }, with: xml.join('') }))];
  return rezip(d.parts, { [MAIN]: splice(d.xml, edits) });
}
