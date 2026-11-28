/**
 * Slide layout (VAN-3033): one slide's content placed on a fixed 16:9
 * canvas in one of the deck layouts, with every piece of text measured, so
 * a slide that does not fit is found here, the same way in every render
 * and export. A slide is never a free canvas: the layout decides where
 * everything goes, and the author decides only what is said.
 */
import { RULES } from './style.ts';
import { INTER, wrapText, type FontMetrics, type FontWeight, type WrappedText } from './text/measure.ts';

const S = RULES.slide;
const UNBOUNDED = Number.MAX_SAFE_INTEGER;

export const SLIDE_LAYOUTS = ['cover', 'section', 'statement', 'bullets', 'columns', 'view', 'picture', 'stats', 'chart', 'table', 'quote', 'drawn'] as const;
export type SlideLayoutName = (typeof SLIDE_LAYOUTS)[number];

export interface SlideBullet {
  readonly text: string;
  /** 0 for a top bullet, 1 for one under it. */
  readonly level: 0 | 1;
  /** Its number in a numbered list; absent for a bullet. */
  readonly number?: number;
}

export interface SlideColumn {
  readonly heading: string;
  readonly paragraphs: readonly string[];
  readonly bullets: readonly SlideBullet[];
}

export interface SlideFigure {
  /** A view of the document, or a picture file or web address. */
  readonly kind: 'view' | 'picture';
  readonly ref: string;
  readonly alt: string;
}

export interface SlideStat {
  readonly value: string;
  readonly label: string;
}

export interface SlideTable {
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** A chart a slide draws (VAN-3035): bars, one slot a label, or a trend, a line a series along the labels. */
export interface SlideChart {
  readonly type: 'bars' | 'trend';
  readonly title?: string;
  readonly labels: readonly string[];
  readonly series: readonly { readonly name: string; readonly values: readonly (number | null)[] }[];
  /** How each number is said: a unit after it, and its places. */
  readonly unit?: string;
  readonly decimals?: number;
}

/** Where a bound block's rows came from and when, said under the body so a reader knows how old the numbers are (VAN-3035). */
export interface SlideSource {
  readonly said: string;
  /** The source did not answer, and these are the last rows it gave. */
  readonly stale: boolean;
}

/** What one slide says, as the parser read it from its `##` section. */
export interface SlideContent {
  readonly id: string;
  readonly title: string;
  /** The line of the slide's heading in the deck's Markdown, counting from 1. */
  readonly line: number;
  readonly layout: SlideLayoutName;
  /** Whether the author named the layout; otherwise it was inferred from what the slide holds. */
  readonly named: boolean;
  readonly paragraphs: readonly string[];
  readonly bullets: readonly SlideBullet[];
  readonly columns: readonly SlideColumn[];
  readonly figure?: SlideFigure;
  readonly stats: readonly SlideStat[];
  readonly chart?: SlideChart;
  readonly table?: SlideTable;
  readonly quote?: string;
  readonly notes?: string;
  readonly source?: SlideSource;
}

/** What a piece of text is to an editor such as PowerPoint: the slide's title, a bullet at its level, the number before a numbered one (which an editor draws itself), or the frame; other text has no role. */
export type SlideTextRole = 'title' | 'bullet' | 'sub-bullet' | 'marker' | 'footer';

/** Which tone a piece of text is drawn in: the slide's ink, its muted ink, or its accent. */
export type SlideTone = 'ink' | 'muted' | 'accent';

export type SlideItem =
  | { readonly kind: 'text'; readonly x: number; readonly y: number; readonly text: WrappedText; readonly size: number; readonly weight: FontWeight; readonly tone: SlideTone; readonly anchor: 'start' | 'middle' | 'end'; readonly role?: SlideTextRole; readonly number?: number }
  | { readonly kind: 'figure'; readonly figure: SlideFigure; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
  | { readonly kind: 'rule'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly tone: SlideTone }
  | { readonly kind: 'dot'; readonly x: number; readonly y: number; readonly r: number; readonly tone: SlideTone }
  | { readonly kind: 'cell'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly head: boolean }
  | { readonly kind: 'logo'; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
  /** A chart's bar, or a legend's swatch, in its series' tone. */
  | { readonly kind: 'bar'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly tone: SlideTone }
  /** A trend's line through its points. */
  | { readonly kind: 'line'; readonly points: readonly { readonly x: number; readonly y: number }[]; readonly tone: SlideTone };

/** The frame a style puts on every slide (VAN-3034); the house frame is the deck's title and the slide's number. */
export interface SlideChrome {
  /** The words at the bottom left; empty hides them. */
  readonly footer: string;
  readonly number: boolean;
  /** A line every slide carries, such as a confidentiality notice. */
  readonly line?: string;
  readonly logo?: { readonly w: number; readonly h: number; readonly place: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'; readonly cover: boolean };
}

/** A slide that does not fit its layout: too much text for its room, more of something than the layout holds, or the wrong content for a named layout. */
export interface SlideProblem {
  readonly code: 'slide-overflow' | 'slide-crowded' | 'slide-layout';
  readonly message: string;
  /** About how many words to cut for the text to fit, when the problem is overflow. */
  readonly cut?: number;
}

export interface SlideFrame {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly items: readonly SlideItem[];
  readonly problems: readonly SlideProblem[];
}

/** What a slide is placed with: its number in the deck, the deck's title for the footer, and the drawn size of each figure it embeds. */
export interface SlideContext {
  readonly number: number;
  readonly deckTitle: string;
  /** The drawn width and height of a view or picture, to keep its shape; undefined fills the room. */
  readonly figureSize: (figure: SlideFigure) => { readonly w: number; readonly h: number } | undefined;
  /** The face text is measured in; the house face when absent. */
  readonly fonts?: FontMetrics;
  /** The style's frame; the house frame when absent. */
  readonly chrome?: SlideChrome;
}

interface Region {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

class Placer {
  readonly items: SlideItem[] = [];
  readonly problems: SlideProblem[] = [];

  constructor(private readonly fonts: FontMetrics) {}

  /** Text wrapped in the slide's face. */
  fit(text: string, size: number, weight: FontWeight, width: number, lines: number, line: number): WrappedText {
    return wrapText(text, size, weight, width, lines, line, this.fonts);
  }

  text(x: number, y: number, text: WrappedText, size: number, weight: FontWeight, tone: SlideTone, anchor: 'start' | 'middle' | 'end' = 'start', role?: SlideTextRole, number?: number): number {
    this.items.push({ kind: 'text', x, y, text, size, weight, tone, anchor, ...(role ? { role } : {}), ...(number !== undefined ? { number } : {}) });
    return text.height;
  }

  /** Text wrapped to a width; past `lines`, the slide is told what to cut. */
  wrap(what: string, text: string, size: number, weight: FontWeight, width: number, line: number, lines: number): WrappedText {
    const full = this.fit(text, size, weight, width, UNBOUNDED, line);
    if (full.lines.length > lines) this.over(what, text, lines / full.lines.length);
    return full.lines.length > lines ? this.fit(text, size, weight, width, lines, line) : full;
  }

  /** Text that takes more room than it has. `kept` is the share that fits. */
  over(what: string, text: string, kept: number): void {
    const words = text.split(/\s+/).filter(Boolean).length;
    const cut = Math.max(1, Math.ceil(words * (1 - kept)));
    this.problems.push({ code: 'slide-overflow', message: `the ${what} does not fit; cut about ${cut} of its ${words} words`, cut });
  }

  crowded(what: string, has: number, max: number): void {
    this.problems.push({ code: 'slide-crowded', message: `the slide has ${has} ${what}, and its layout holds ${max}; split it into two slides` });
  }
}

/** Lines that fit a height, at a line height. */
function linesIn(height: number, size: number, line: number): number {
  return Math.max(1, Math.floor(height / (size * line)));
}

/** Places one slide. Problems say what to cut; the frame still draws, clipped to its room. */
export function layoutSlide(content: SlideContent, ctx: SlideContext): SlideFrame {
  const p = new Placer(ctx.fonts ?? INTER);
  const area: Region = { x: S.padX, y: S.padTop, w: S.width - S.padX * 2, h: S.height - S.padTop - S.padBottom };
  checkNamed(content, p);
  // A drawn slide is the picture its author made, edge to edge, with nothing of the deck's added: no title, no frame.
  if (content.layout === 'drawn') {
    if (content.figure) figure({ ...content, paragraphs: [] }, { x: 0, y: 0, w: S.width, h: S.height }, p, ctx);
    if (content.paragraphs.length || content.bullets.length || content.columns.length || content.stats.length || content.table || content.chart || content.quote !== undefined) p.problems.push({ code: 'slide-layout', message: 'a drawn slide shows its picture alone; move its words into the picture, or to Notes:' });
    return { id: content.id, width: S.width, height: S.height, items: p.items, problems: p.problems };
  }
  switch (content.layout) {
    case 'cover':
      cover(content, area, p);
      break;
    case 'section':
      section(content, area, p);
      break;
    case 'statement':
      statement(content, area, p);
      break;
    case 'quote':
      quote(content, area, p);
      break;
    default: {
      const body = titled(content, area, p);
      if (content.layout === 'columns') columns(content, body, p);
      else if (content.layout === 'view' || content.layout === 'picture') figure(content, body, p, ctx);
      else if (content.layout === 'stats') stats(content, body, p);
      else if (content.layout === 'chart') chart(content, body, p);
      else if (content.layout === 'table') table(content, body, p);
      else flow(content.paragraphs, content.bullets, body, p, S.body, S.bullet, S.sub);
    }
  }
  if (content.source) sourceLine(content.source, area, p);
  footer(content, ctx, p);
  return { id: content.id, width: S.width, height: S.height, items: p.items, problems: p.problems };
}

/** A named layout that has nothing of what it shows. */
function checkNamed(c: SlideContent, p: Placer): void {
  if (!c.named) return;
  const missing =
    (c.layout === 'view' && c.figure?.kind !== 'view') ||
    (c.layout === 'picture' && c.figure?.kind !== 'picture') ||
    (c.layout === 'drawn' && !c.figure) ||
    (c.layout === 'stats' && !c.stats.length) ||
    (c.layout === 'chart' && !c.chart) ||
    (c.layout === 'table' && !c.table) ||
    (c.layout === 'quote' && c.quote === undefined) ||
    (c.layout === 'columns' && c.columns.length < 2);
  if (missing) p.problems.push({ code: 'slide-layout', message: `the slide names layout ${c.layout} and holds nothing it shows` });
}

/** The title at the top of a content slide; answers the room under it. */
function titled(c: SlideContent, area: Region, p: Placer): Region {
  const t = p.wrap('title', c.title, S.title, 'semibold', area.w, S.titleLine, S.titleLines);
  const h = p.text(area.x, area.y, t, S.title, 'semibold', 'ink', 'start', 'title') + S.titleGap;
  return { x: area.x, y: area.y + h, w: area.w, h: area.h - h };
}

function cover(c: SlideContent, area: Region, p: Placer): void {
  const t = p.wrap('title', c.title, S.cover, 'semibold', area.w, S.coverLine, S.coverLines);
  const subs = c.paragraphs.map((s) => p.fit(s, S.coverSub, 'regular', area.w, UNBOUNDED, S.bodyLine));
  const subH = subs.reduce((a, s) => a + s.height + S.paraGap, 0);
  const h = S.coverRule + S.coverGap + t.height + (subs.length ? S.coverGap + subH - S.paraGap : 0);
  if (h > area.h) p.over('subtitle', c.paragraphs.join(' '), Math.max(0, (area.h - (h - subH)) / subH));
  let y = area.y + Math.max(0, (area.h - h) / 2);
  p.items.push({ kind: 'rule', x: area.x, y, w: S.coverRuleW, h: S.coverRule, tone: 'accent' });
  y += S.coverRule + S.coverGap;
  y += p.text(area.x, y, t, S.cover, 'semibold', 'ink', 'start', 'title') + S.coverGap;
  for (const s of subs) y += p.text(area.x, y, s, S.coverSub, 'regular', 'muted') + S.paraGap;
}

function section(c: SlideContent, area: Region, p: Placer): void {
  const t = p.wrap('title', c.title, S.section, 'semibold', area.w, S.sectionLine, S.sectionLines);
  const subs = c.paragraphs.map((s) => p.fit(s, S.body, 'regular', area.w, UNBOUNDED, S.bodyLine));
  const h = S.coverRule + S.coverGap + t.height + subs.reduce((a, s) => a + S.paraGap + s.height, 0);
  if (h > area.h) p.over('text', c.paragraphs.join(' '), area.h / h);
  let y = area.y + Math.max(0, (area.h - h) / 2);
  p.items.push({ kind: 'rule', x: area.x, y, w: S.coverRuleW, h: S.coverRule, tone: 'accent' });
  y += S.coverRule + S.coverGap;
  y += p.text(area.x, y, t, S.section, 'semibold', 'ink', 'start', 'title');
  for (const s of subs) y += S.paraGap + p.text(area.x, y + S.paraGap, s, S.body, 'regular', 'muted');
}

function statement(c: SlideContent, area: Region, p: Placer): void {
  const eyebrow = p.fit(c.title, S.caption, 'semibold', area.w, S.titleLines, S.captionLine);
  p.text(area.x, area.y, eyebrow, S.caption, 'semibold', 'accent', 'start', 'title');
  const room: Region = { x: area.x, y: area.y + eyebrow.height + S.titleGap, w: area.w, h: area.h - eyebrow.height - S.titleGap };
  const said = c.paragraphs.join(' ');
  const t = p.wrap('statement', said, S.statement, 'semibold', room.w, S.statementLine, linesIn(room.h, S.statement, S.statementLine));
  p.text(room.x, room.y + Math.max(0, (room.h - t.height) / 2), t, S.statement, 'semibold', 'ink');
}

function quote(c: SlideContent, area: Region, p: Placer): void {
  const mark = p.fit('“', S.quoteMark, 'semibold', area.w, 1, 1);
  p.text(area.x, area.y, mark, S.quoteMark, 'semibold', 'accent');
  const by = c.paragraphs.join(' ');
  const byText = by ? p.fit(by, S.quoteBy, 'regular', area.w, S.titleLines, S.bodyLine) : undefined;
  const top = area.y + mark.lineHeight / 2;
  const room = area.h - (top - area.y) - (byText ? byText.height + S.quoteGap : 0);
  const t = p.wrap('quote', c.quote ?? '', S.quote, 'medium', area.w, S.quoteLine, linesIn(room, S.quote, S.quoteLine));
  const y = p.text(area.x, top, t, S.quote, 'medium', 'ink') + top + S.quoteGap;
  if (byText) p.text(area.x, y, byText, S.quoteBy, 'regular', 'muted');
}

/** Paragraphs then bullets, top down, in a region; past its bottom the slide is told to cut. */
function flow(paragraphs: readonly string[], bullets: readonly SlideBullet[], r: Region, p: Placer, bodySize: number, bulletSize: number, subSize: number, line = S.bodyLine): number {
  if (bullets.length > S.maxBullets) p.crowded('bullets', bullets.length, S.maxBullets);
  const blocks: { what: string; text: string; wrapped: WrappedText; x: number; size: number; dot?: { r: number; tone: SlideTone }; number?: number; gap: number }[] = [];
  for (const para of paragraphs) blocks.push({ what: 'text', text: para, wrapped: p.fit(para, bodySize, 'regular', r.w, UNBOUNDED, line), x: r.x, size: bodySize, gap: S.paraGap });
  for (const b of bullets) {
    const indent = S.bulletIndent + (b.level ? S.subIndent : 0);
    const size = b.level ? subSize : bulletSize;
    blocks.push({ what: 'bullet', text: b.text, wrapped: p.fit(b.text, size, 'regular', r.w - indent, UNBOUNDED, S.bulletLine), x: r.x + indent, size, dot: { r: b.level ? S.subMarker : S.marker, tone: b.level ? 'muted' : 'accent' }, ...(b.number !== undefined ? { number: b.number } : {}), gap: S.bulletGap });
  }
  let y = r.y;
  const bottom = r.y + r.h;
  for (const b of blocks) {
    if (y + b.wrapped.height > bottom) {
      const fits = Math.floor(Math.max(0, bottom - y) / b.wrapped.lineHeight);
      const rest = blocks.slice(blocks.indexOf(b));
      const words = rest.map((x) => x.text).join(' ');
      const total = rest.reduce((a, x) => a + x.wrapped.lines.length, 0);
      p.over(b.what === 'bullet' ? 'list' : 'text', words, Math.min(1, fits / total));
      break;
    }
    // A numbered item carries its number where a bullet carries its dot.
    if (b.number !== undefined) p.text(b.x - S.markerGap, y, p.fit(`${b.number}.`, b.size, 'semibold', S.bulletIndent, 1, S.bulletLine), b.size, 'semibold', b.dot!.tone, 'end', 'marker');
    else if (b.dot) p.items.push({ kind: 'dot', x: b.x - S.bulletIndent / 2, y: y + b.wrapped.lineHeight / 2, r: b.dot.r, tone: b.dot.tone });
    p.text(b.x, y, b.wrapped, b.size, 'regular', b.what === 'text' && bullets.length ? 'muted' : 'ink', 'start', b.dot ? (b.dot.r === S.marker ? 'bullet' : 'sub-bullet') : undefined, b.number);
    y += b.wrapped.height + b.gap;
  }
  return y - r.y;
}

function columns(c: SlideContent, r: Region, p: Placer): void {
  const cols = c.columns.slice(0, S.maxColumns);
  if (c.columns.length > S.maxColumns) p.crowded('columns', c.columns.length, S.maxColumns);
  let top = r.y;
  if (c.paragraphs.length) top += flow(c.paragraphs, [], r, p, S.body, S.bullet, S.sub) + S.paraGap;
  const w = (r.w - S.columnGap * (cols.length - 1)) / Math.max(1, cols.length);
  cols.forEach((col, i) => {
    const x = r.x + i * (w + S.columnGap);
    p.items.push({ kind: 'rule', x, y: top, w, h: S.columnRule, tone: 'accent' });
    let y = top + S.columnRule + S.columnRuleGap;
    if (col.heading) {
      const head = p.wrap(`heading of column ${i + 1}`, col.heading, S.columnHead, 'semibold', w, S.columnHeadLine, S.titleLines);
      y += p.text(x, y, head, S.columnHead, 'semibold', 'ink') + S.columnHeadGap;
    }
    flow(col.paragraphs, col.bullets, { x, y, w, h: r.y + r.h - y }, p, S.column, S.column, S.column, S.columnLine);
  });
}

function figure(c: SlideContent, r: Region, p: Placer, ctx: SlideContext): void {
  let room = r;
  if (c.paragraphs.length) {
    const caption = p.wrap('caption', c.paragraphs.join(' '), S.caption, 'regular', r.w, S.captionLine, S.titleLines);
    const h = p.text(r.x, r.y, caption, S.caption, 'regular', 'muted') + S.captionGap;
    room = { x: r.x, y: r.y + h, w: r.w, h: r.h - h };
  }
  if (!c.figure) return;
  const size = ctx.figureSize(c.figure);
  const scale = size ? Math.min(room.w / size.w, room.h / size.h) : 1;
  const w = size ? size.w * scale : room.w;
  const h = size ? size.h * scale : room.h;
  p.items.push({ kind: 'figure', figure: c.figure, x: room.x + (room.w - w) / 2, y: room.y + (room.h - h) / 2, w, h });
}

function stats(c: SlideContent, r: Region, p: Placer): void {
  const list = c.stats.slice(0, S.maxStats);
  if (c.stats.length > S.maxStats) p.crowded('numbers', c.stats.length, S.maxStats);
  if (!list.length) return;
  const w = (r.w - S.statGap * (list.length - 1)) / list.length;
  // The numbers share one size: the largest at which the widest fits its column, down to a floor.
  const widest = Math.max(...list.map((s) => p.fit(s.value, S.stat, 'semibold', UNBOUNDED, 1, S.statLine).width));
  const size = Math.max(S.statMin, Math.min(S.stat, Math.floor((S.stat * w) / Math.max(1, widest))));
  const placed = list.map((s, i) => {
    const value = p.fit(s.value, size, 'semibold', UNBOUNDED, 1, S.statLine);
    if (value.width > w) p.over(`number ${i + 1}`, s.value, w / value.width);
    return { value, label: p.wrap(`label of number ${i + 1}`, s.label, S.statLabel, 'regular', w, S.statLabelLine, S.titleLines + 1) };
  });
  const h = Math.max(...placed.map((s) => s.value.height + S.statLabelGap + s.label.height));
  const y = r.y + Math.max(0, (r.h - h) / 2);
  placed.forEach((s, i) => {
    const x = r.x + i * (w + S.statGap);
    p.items.push({ kind: 'rule', x, y: y - S.columnRuleGap, w, h: S.columnRule, tone: 'accent' });
    p.text(x, y, s.value, size, 'semibold', 'ink');
    p.text(x, y + s.value.height + S.statLabelGap, s.label, S.statLabel, 'regular', 'muted');
  });
}

/** The tone of each series: the accent first, then the ink, then the muted ink. */
const SERIES: readonly SlideTone[] = ['accent', 'ink', 'muted'];

/** A number as a chart says it: its places, then its unit. */
export function chartNumber(v: number, decimals?: number, unit?: string): string {
  const places = decimals ?? (Number.isInteger(v) ? 0 : Math.abs(v) < 10 ? 1 : 0);
  return `${v.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places })}${unit ?? ''}`;
}

function chart(c: SlideContent, r: Region, p: Placer): void {
  const ch = c.chart;
  if (!ch) return;
  let top = r.y;
  const said = [...(ch.title ? [ch.title] : []), ...c.paragraphs].join(' ');
  if (said) {
    const caption = p.wrap('caption', said, S.caption, 'regular', r.w, S.captionLine, S.titleLines);
    top += p.text(r.x, top, caption, S.caption, 'regular', 'muted') + S.captionGap;
  }
  const series = ch.series.slice(0, S.maxSeries);
  if (ch.series.length > S.maxSeries) p.crowded('series', ch.series.length, S.maxSeries);
  const max = ch.type === 'bars' ? S.maxBars : S.maxPoints;
  const labels = ch.labels.slice(0, max);
  if (ch.labels.length > max) p.crowded(ch.type === 'bars' ? 'bars' : 'points', ch.labels.length, max);
  if (!labels.length || !series.length) return;
  const legendH = series.length > 1 ? S.chartLabel * S.chartLabelLine + S.chartGap : 0;
  const labelH = S.chartLabel * S.chartLabelLine * S.chartLabelLines + S.chartGap;
  const valueH = S.chartValue * S.chartLabelLine + S.chartGap;
  const plot: Region = { x: r.x, y: top + valueH, w: r.w, h: r.y + r.h - top - valueH - labelH - legendH };
  if (plot.h < S.chartMinPlot) {
    p.over('chart', said, 0);
    return;
  }
  const values = series.flatMap((s) => s.values.slice(0, labels.length)).filter((v): v is number => v !== null && Number.isFinite(v));
  const hi = Math.max(0, ...values);
  // A trend whose numbers stand far from zero starts a little under its least, so its shape shows.
  const least = Math.min(...values);
  const lo = ch.type === 'trend' && least > 0 && least > hi / 2 ? least - (hi - least) * 0.25 : Math.min(0, least);
  const span = hi - lo || 1;
  const yOf = (v: number): number => plot.y + plot.h - ((v - lo) / span) * plot.h;
  const slot = plot.w / labels.length;
  const say = (v: number): string => chartNumber(v, ch.decimals, ch.unit);
  if (ch.type === 'bars') {
    const w = (slot * S.chartBar) / series.length;
    labels.forEach((_l, i) => {
      series.forEach((s, k) => {
        const v = s.values[i];
        if (v === null || v === undefined || !Number.isFinite(v)) return;
        const x = plot.x + i * slot + (slot - w * series.length) / 2 + k * w;
        const y0 = yOf(Math.max(0, lo)), y1 = yOf(v);
        p.items.push({ kind: 'bar', x, y: Math.min(y0, y1), w, h: Math.max(1, Math.abs(y0 - y1)), tone: SERIES[k]! });
        if (series.length === 1) p.text(x + w / 2, Math.min(y0, y1) - valueH + S.chartGap / 2, p.fit(say(v), S.chartValue, 'semibold', slot, 1, S.chartLabelLine), S.chartValue, 'semibold', 'ink', 'middle');
      });
    });
  } else {
    const step = labels.length > 1 ? plot.w / (labels.length - 1) : 0;
    series.forEach((s, k) => {
      const points = s.values.slice(0, labels.length).flatMap((v, i) => (v === null || !Number.isFinite(v) ? [] : [{ x: plot.x + i * step, y: yOf(v) }]));
      if (!points.length) return;
      p.items.push({ kind: 'line', points, tone: SERIES[k]! });
      const last = s.values.slice(0, labels.length).filter((v): v is number => v !== null && Number.isFinite(v)).pop()!;
      const end = points[points.length - 1]!;
      p.text(end.x, end.y - valueH, p.fit(say(last), S.chartValue, 'semibold', slot * 2, 1, S.chartLabelLine), S.chartValue, 'semibold', SERIES[k]!, labels.length > 1 ? 'end' : 'start');
    });
  }
  p.items.push({ kind: 'rule', x: plot.x, y: yOf(Math.max(0, lo)), w: plot.w, h: S.chartBase, tone: 'muted' });
  // A trend with many points names only some, evenly, always the first and the last.
  const every = ch.type === 'trend' ? Math.max(1, Math.ceil(labels.length / 8)) : 1;
  const labelY = plot.y + plot.h + S.chartGap;
  labels.forEach((l, i) => {
    if (i % every && i !== labels.length - 1) return;
    const x = ch.type === 'bars' ? plot.x + i * slot + slot / 2 : plot.x + i * (labels.length > 1 ? plot.w / (labels.length - 1) : 0);
    const anchor = ch.type === 'bars' ? 'middle' : i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle';
    const width = ch.type === 'bars' ? slot - S.chartGap / 2 : slot * every;
    p.text(x, labelY, p.fit(l, S.chartLabel, 'regular', width, S.chartLabelLines, S.chartLabelLine), S.chartLabel, 'regular', 'muted', anchor);
  });
  if (legendH) {
    let x = plot.x;
    const y = r.y + r.h - S.chartLabel * S.chartLabelLine;
    series.forEach((s, k) => {
      p.items.push({ kind: 'bar', x, y: y + (S.chartLabel * S.chartLabelLine - S.chartSwatch) / 2, w: S.chartSwatch, h: S.chartSwatch, tone: SERIES[k]! });
      const name = p.fit(s.name, S.chartLabel, 'regular', r.w / series.length - S.chartSwatch - S.chartGap * 2, 1, S.chartLabelLine);
      p.text(x + S.chartSwatch + S.chartGap / 2, y, name, S.chartLabel, 'regular', 'muted');
      x += S.chartSwatch + S.chartGap + name.width + S.chartGap * 2;
    });
  }
}

/** Where a bound block's rows came from, on one line under the body. */
function sourceLine(s: SlideSource, area: Region, p: Placer): void {
  const text = p.fit(s.stale ? `Stale. ${s.said}` : s.said, S.line, 'regular', area.w / 2, 1, 1);
  p.text(area.x, area.y + area.h + S.sourceGap, text, S.line, s.stale ? 'medium' : 'regular', s.stale ? 'accent' : 'muted');
}

function table(c: SlideContent, r: Region, p: Placer): void {
  if (!c.table) return;
  const rows = c.table.rows.slice(0, S.maxRows);
  if (c.table.rows.length > S.maxRows) p.crowded('table rows', c.table.rows.length, S.maxRows);
  const n = Math.max(c.table.header.length, ...rows.map((row) => row.length));
  const w = r.w / Math.max(1, n);
  const all = [c.table.header, ...rows];
  let y = r.y;
  all.forEach((row, ri) => {
    const head = ri === 0;
    const size = head ? S.headCell : S.cell;
    const cells = Array.from({ length: n }, (_, ci) => p.fit(row[ci] ?? '', size, head ? 'semibold' : 'regular', w - S.cellPadX * 2, UNBOUNDED, S.cellLine));
    const h = Math.max(...cells.map((t) => t.height)) + S.cellPadY * 2;
    if (y + h > r.y + r.h) {
      p.over('table', all.slice(ri).flat().join(' '), 0);
      return;
    }
    cells.forEach((t, ci) => {
      p.items.push({ kind: 'cell', x: r.x + ci * w, y, w, h, head });
      p.text(r.x + ci * w + S.cellPadX, y + S.cellPadY, t, size, head ? 'semibold' : 'regular', head ? 'muted' : 'ink');
    });
    y += h;
  });
}

/** The frame: the footer words at the bottom left, the number at the bottom right, a fixed line between, and the logo in its corner. The cover carries only the logo, when the style asks. */
function footer(c: SlideContent, ctx: SlideContext, p: Placer): void {
  const chrome = ctx.chrome ?? { footer: ctx.deckTitle, number: true };
  const cover = c.layout === 'cover';
  const logo = chrome.logo && (!cover || chrome.logo.cover) ? chrome.logo : undefined;
  let left = S.padX;
  let right = S.width - S.padX;
  if (logo) {
    const top = logo.place.startsWith('top');
    const x = logo.place.endsWith('left') ? S.padX : S.width - S.padX - logo.w;
    const y = top ? (S.padTop - logo.h) / 2 : S.height - S.footerY + S.footer / 2 - logo.h / 2;
    p.items.push({ kind: 'logo', x, y, w: logo.w, h: logo.h });
    if (!top && logo.place.endsWith('left')) left += logo.w + S.logoGap;
    if (!top && logo.place.endsWith('right')) right -= logo.w + S.logoGap;
  }
  if (cover) return;
  const y = S.height - S.footerY;
  // Three columns on one row: the footer words, the fixed line in the middle, the number.
  const third = (S.width - S.padX * 2) / 3;
  if (chrome.footer) p.text(left, y, p.fit(chrome.footer, S.footer, 'medium', third - (left - S.padX), 1, 1), S.footer, 'medium', 'muted', 'start', 'footer');
  if (chrome.number) p.text(right, y, p.fit(String(ctx.number), S.footer, 'medium', third, 1, 1), S.footer, 'medium', 'muted', 'end', 'footer');
  if (chrome.line) p.text(S.width / 2, y + (S.footer - S.line) / 2, p.fit(chrome.line, S.line, 'regular', third, 1, 1), S.line, 'regular', 'muted', 'middle', 'footer');
}
