/**
 * A deck's Markdown as slides (VAN-3033). Each `##` section is one slide:
 * the heading is its title and its `{#id}` anchor, else a slug of the
 * title, is its id, so `deck.md#fit` addresses one slide. A first line
 * `layout: columns` names the layout; otherwise it is inferred from what
 * the slide holds. Everything after a line `Notes:` is the speaker's notes.
 *
 * In a slide: paragraphs, bullet lists (two levels), `###` sections as
 * columns, one embedded view (`![](view:context)`) or picture, a block
 * quote and its source (or, beside other content, a callout), a prompt for
 * Sprout (its words, set apart as a quote is), a pipe table, and `stats`, `chart`, and `table`
 * blocks in the grammar of an Orrery report layout (`blocks.ts`). Box names (`[[orders-api]]`)
 * read as the box's name. A slide never carries a look of its own.
 */
import MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';
import { SLIDE_LAYOUTS, type SlideBullet, type SlideChart, type SlideColumn, type SlideContent, type SlideFigure, type SlideLayoutName, type SlideStat, type SlideTable } from '@vantage/layout';
import { anchorSlug } from '../doc.ts';
import { promptOf, promptRead } from '../doc-prompt.ts';
import { BLOCKS, fillBlock, type BlockKind, type DeckSets, type FilledBlocks } from './blocks.ts';

/** A problem with the deck's text itself, before any slide is placed. */
export interface DeckTextProblem {
  readonly line: number;
  readonly code: 'deck-preamble' | 'deck-layout' | 'deck-block' | 'deck-duplicate' | 'deck-empty';
  readonly message: string;
}

export interface ParsedDeck {
  readonly slides: readonly SlideContent[];
  readonly problems: readonly DeckTextProblem[];
  /** Boxes the slides name, views they embed, and pictures they show, for the save to check. */
  readonly nodes: readonly string[];
  readonly figures: readonly string[];
  readonly files: readonly string[];
}

const HEADING = /^##\s+(.*?)\s*$/;
const ANCHOR = /\s*\{#([A-Za-z0-9][A-Za-z0-9_.:-]*)\}\s*$/;
const LAYOUT = /^layout:\s*([a-z]+)\s*$/;
const NOTES = /^notes:\s*(.*)$/i;
const FENCE = /^(```|~~~)/;
const REF = /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g;

const md = new MarkdownIt({ html: false, linkify: false, typographer: false });

/** Reads a deck. `nameOf` gives a box's name for `[[id]]`; an unknown box reads as its id and is listed in `nodes` for the save to refuse. `sets` are the data sets its blocks may read. */
export function parseDeck(markdown: string, nameOf: (id: string) => string | undefined, sets?: DeckSets): ParsedDeck {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const problems: DeckTextProblem[] = [];
  const refs = { nodes: new Set<string>(), figures: new Set<string>(), files: new Set<string>() };
  const sections: { title: string; line: number; body: string[] }[] = [];
  let fenced = false;
  lines.forEach((l, i) => {
    if (FENCE.test(l.trim())) fenced = !fenced;
    const h = fenced ? null : HEADING.exec(l);
    if (h) sections.push({ title: h[1]!, line: i + 1, body: [] });
    else if (sections.length) sections[sections.length - 1]!.body.push(l);
    else if (l.trim() && !/^#\s/.test(l)) problems.push({ line: i + 1, code: 'deck-preamble', message: 'text before the first slide; every slide starts with a ## heading' });
  });
  if (!sections.length) problems.push({ line: 1, code: 'deck-empty', message: 'the deck has no slides; start each slide with a ## heading' });
  const seen = new Set<string>();
  const slides = sections.map((s, index) => {
    const slide = readSlide(s.title, s.line, index, s.body, nameOf, refs, problems, sets);
    if (seen.has(slide.id)) problems.push({ line: s.line, code: 'deck-duplicate', message: `two slides have the id ${slide.id}; give one its own {#id}` });
    seen.add(slide.id);
    return slide;
  });
  return { slides, problems, nodes: [...refs.nodes], figures: [...refs.figures], files: [...refs.files] };
}

type Refs = { nodes: Set<string>; figures: Set<string>; files: Set<string> };

function readSlide(heading: string, line: number, index: number, body: string[], nameOf: (id: string) => string | undefined, refs: Refs, problems: DeckTextProblem[], sets: DeckSets | undefined): SlideContent {
  const anchor = ANCHOR.exec(heading);
  const titleSrc = anchor ? heading.slice(0, anchor.index) : heading;
  const title = plain(titleSrc, nameOf, refs);
  const id = anchor?.[1] ?? anchorSlug(title);
  let rest = body;
  let named: SlideLayoutName | undefined;
  const first = rest.findIndex((l) => l.trim());
  const lm = first >= 0 ? LAYOUT.exec(rest[first]!.trim()) : null;
  if (lm) {
    if ((SLIDE_LAYOUTS as readonly string[]).includes(lm[1]!)) named = lm[1] as SlideLayoutName;
    else problems.push({ line: line + 1 + first, code: 'deck-layout', message: `no layout ${lm[1]}; use ${SLIDE_LAYOUTS.join(', ')}` });
    rest = rest.slice(first + 1);
  }
  let notes: string | undefined;
  let fenced = false;
  const cut = rest.findIndex((l) => {
    if (FENCE.test(l.trim())) fenced = !fenced;
    return !fenced && NOTES.test(l.trim());
  });
  if (cut >= 0) {
    const head = NOTES.exec(rest[cut]!.trim())![1]!;
    notes = [head, ...rest.slice(cut + 1)].join('\n').trim() || undefined;
    rest = rest.slice(0, cut);
  }
  const { sources, ...read } = readBody(md.parse(rest.join('\n'), {}), nameOf, refs, problems, line + 1 + (lm ? first + 1 : 0), sets);
  const content = asCallout(read, named);
  const layout = named ?? infer(content, index);
  const source = sources.length ? { said: sources.map((x) => x.said).join('. '), stale: sources.some((x) => x.stale) } : undefined;
  return { id, title, line, layout, named: named !== undefined, ...content, ...(notes !== undefined ? { notes } : {}), ...(source ? { source } : {}) };
}

interface Body {
  paragraphs: string[];
  bullets: SlideBullet[];
  columns: SlideColumn[];
  figure?: SlideFigure;
  stats: SlideStat[];
  chart?: SlideChart;
  table?: SlideTable;
  quote?: string;
  callout?: string;
  sources: FilledBlocks['sources'];
}

/** The slide's body from its tokens: text before any `###` is the slide's own, each `###` opens a column. */
function readBody(tokens: readonly Token[], nameOf: (id: string) => string | undefined, refs: Refs, problems: DeckTextProblem[], firstLine: number, sets: DeckSets | undefined): Body {
  const out: Body = { paragraphs: [], bullets: [], columns: [], stats: [], sources: [] };
  const drawn = new Set<BlockKind>();
  let column: { heading: string; paragraphs: string[]; bullets: SlideBullet[] } | undefined;
  let depth = -1;
  // Each open list: whether it is numbered, and the number of its next item.
  const lists: { numbered: boolean; next: number }[] = [];
  let inQuote = false;
  const quote: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    const at = firstLine + (t.map?.[0] ?? 0);
    if (t.type === 'heading_open' && t.tag === 'h3') {
      column = { heading: plain(tokens[i + 1]?.content ?? '', nameOf, refs), paragraphs: [], bullets: [] };
      out.columns.push(column);
      i += 2;
    } else if (t.type === 'bullet_list_open' || t.type === 'ordered_list_open') {
      depth++;
      lists.push({ numbered: t.type === 'ordered_list_open', next: Number(t.attrGet('start') ?? 1) });
    } else if (t.type === 'bullet_list_close' || t.type === 'ordered_list_close') {
      depth--;
      lists.pop();
    }
    else if (t.type === 'blockquote_open') inQuote = true;
    else if (t.type === 'blockquote_close') inQuote = false;
    else if (t.type === 'inline' && tokens[i - 1]?.type === 'paragraph_open') {
      const image = onlyImage(t);
      if (image) {
        if (out.figure) problems.push({ line: at, code: 'deck-block', message: 'a slide shows one view or picture; move the next one to a slide of its own' });
        else out.figure = image;
        if (image.kind === 'view') refs.figures.add(image.ref);
        else if (!/^https?:/i.test(image.ref)) refs.files.add(image.ref);
        continue;
      }
      const text = plain(t.content, nameOf, refs);
      if (inQuote) quote.push(text);
      else if (depth >= 0) {
        const list = lists[lists.length - 1]!;
        // Only an item's first paragraph is numbered; a second one under it reads as a bullet of its own.
        const number = list.numbered && tokens[i - 2]?.type === 'list_item_open' ? list.next++ : undefined;
        (column ?? out).bullets.push({ text, level: depth > 0 ? 1 : 0, ...(number !== undefined ? { number } : {}) });
      }
      else (column ?? out).paragraphs.push(text);
    } else if (t.type === 'fence') {
      const info = t.info.trim();
      const kind = BLOCKS.find((b) => b === info);
      const prompt = promptOf(info, t.content);
      // A room cannot press a button, so a prompt for Sprout is words set apart, as a quote is.
      if (prompt) quote.push(`${prompt.title ? `${prompt.title}: ` : ''}${promptRead(prompt).replace(/\s*\n\s*/g, ' ')}`);
      else if (!kind) problems.push({ line: at, code: 'deck-block', message: `a slide draws no ${info || 'plain'} code block; blocks a slide draws: ${BLOCKS.join(', ')}` });
      else if (drawn.has(kind) && kind !== 'stats') problems.push({ line: at, code: 'deck-block', message: `a slide shows one ${kind}; move the next one to a slide of its own` });
      else {
        drawn.add(kind);
        if (kind === 'table' && out.table) problems.push({ line: at, code: 'deck-block', message: 'a slide shows one table; move the next one to a slide of its own' });
        fillBlock(kind, t.content, sets, out, (message) => problems.push({ line: at, code: 'deck-block', message }));
      }
    } else if (t.type === 'table_open') {
      const { table, end } = readTable(tokens, i, nameOf, refs);
      if (out.table) problems.push({ line: at, code: 'deck-block', message: 'a slide shows one table; move the next one to a slide of its own' });
      out.table = table;
      i = end;
    }
  }
  if (quote.length) out.quote = quote.join(' ');
  // One `###` section is not columns: its heading and words join the slide's own.
  if (out.columns.length === 1) {
    const only = out.columns.pop()!;
    out.paragraphs.push(...(only.heading ? [only.heading] : []), ...only.paragraphs);
    out.bullets.push(...only.bullets);
  }
  return out;
}

/** A `>` line on a slide that shows something else, or on one whose author named another layout, is its callout; alone, or with only its source under it, it is the slide's quote. */
function asCallout<T extends Omit<Body, 'sources'>>(c: T, named: SlideLayoutName | undefined): T {
  if (c.quote === undefined || named === 'quote') return c;
  const other = c.bullets.length > 0 || c.columns.length > 0 || c.figure !== undefined || c.stats.length > 0 || c.chart !== undefined || c.table !== undefined;
  if (!other && named === undefined) return c;
  const { quote, ...rest } = c;
  return { ...rest, callout: quote } as T;
}

/** A paragraph that is one picture: `![alt](view:id)` embeds a view, any other address is a picture. */
function onlyImage(t: Token): SlideFigure | undefined {
  const kids = (t.children ?? []).filter((k) => !(k.type === 'text' && !k.content.trim()) && k.type !== 'softbreak');
  if (kids.length !== 1 || kids[0]!.type !== 'image') return undefined;
  const img = kids[0]!;
  const src = img.attrGet('src') ?? '';
  const alt = img.children?.map((c) => c.content).join('') ?? img.content;
  // Markdown escapes `>` in an address; a view of another document is `view:map>seam` (VAN-3040).
  return /^view:/i.test(src) ? { kind: 'view', ref: safeDecode(src.slice(5)), alt } : { kind: 'picture', ref: src.replace(/^\.\//, ''), alt };
}

function readTable(tokens: readonly Token[], start: number, nameOf: (id: string) => string | undefined, refs: Refs): { table: SlideTable; end: number } {
  const header: string[] = [];
  const rows: string[][] = [];
  let row: string[] | undefined;
  let inHead = false;
  let i = start;
  for (; i < tokens.length && tokens[i]!.type !== 'table_close'; i++) {
    const t = tokens[i]!;
    if (t.type === 'thead_open') inHead = true;
    else if (t.type === 'thead_close') inHead = false;
    else if (t.type === 'tr_open') row = [];
    else if (t.type === 'tr_close' && row) {
      if (inHead) header.push(...row);
      else rows.push(row);
    } else if (t.type === 'inline' && row) row.push(plain(t.content, nameOf, refs));
  }
  return { table: { header, rows }, end: i };
}

/** Inline Markdown as the words a slide shows: box names for `[[id]]`, link text for links, no emphasis marks. */
function plain(src: string, nameOf: (id: string) => string | undefined, refs: Refs): string {
  return src
    .replace(REF, (_m, ref: string, words: string | undefined) => {
      const id = ref.trim();
      if (words !== undefined) {
        if (!/^(decision|item):/i.test(id)) refs.nodes.add(id);
        return words.trim();
      }
      if (/^(decision|item):/i.test(id)) return id.replace(/^(decision|item):/i, '').trim();
      refs.nodes.add(id);
      return nameOf(id) ?? id;
    })
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_](\S(?:.*?\S)?)[*_](?![\w*])/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A slide of one short paragraph and no more is a statement; a longer one is read as text. */
const STATEMENT_WORDS = 24;

/** The layout a slide's content asks for, when its author named none. The first slide with only words is the cover. */
function infer(c: Omit<Body, 'sources'>, index: number): SlideLayoutName {
  if (c.figure) return c.figure.kind;
  if (c.chart) return 'chart';
  if (c.stats.length) return 'stats';
  if (c.table) return 'table';
  if (c.quote !== undefined) return 'quote';
  if (c.columns.length >= 2) return 'columns';
  if (c.bullets.length) return 'bullets';
  if (index === 0) return 'cover';
  if (!c.paragraphs.length) return 'section';
  const words = c.paragraphs.join(' ').split(/\s+/).length;
  return c.paragraphs.length > 1 || words > STATEMENT_WORDS ? 'bullets' : 'statement';
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
