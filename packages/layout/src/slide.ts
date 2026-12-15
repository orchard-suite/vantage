/**
 * Slide layout (VAN-3033): one slide's content placed on a fixed 16:9
 * canvas in one of the deck layouts, with every piece of text measured, so
 * a slide that does not fit is found here, the same way in every render
 * and export. A slide is never a free canvas: the layout decides where
 * everything goes, and the author decides only what is said.
 */
import { RULES } from './style.ts';
import { INTER, type WrappedText } from './text/measure.ts';
import type { Region, SlideBullet, SlideContent, SlideContext, SlideFrame, SlideParts, SlideSource, SlideTone } from './slide-types.ts';
import { linesIn, Placer, UNBOUNDED } from './slide-placer.ts';
import { chart } from './slide-chart.ts';

export * from './slide-types.ts';
export { chartNumber } from './slide-chart.ts';

const S = RULES.slide;

/** Places one slide. Problems say what to cut; the frame still draws, clipped to its room. */
export function layoutSlide(content: SlideContent, ctx: SlideContext): SlideFrame {
  const p = new Placer(ctx.fonts ?? INTER);
  const area: Region = { x: S.padX, y: S.padTop, w: S.width - S.padX * 2, h: S.height - S.padTop - S.padBottom };
  const parts = ctx.chrome?.parts ?? {};
  checkNamed(content, p);
  // A drawn slide is the picture its author made, edge to edge, with nothing of the deck's added: no title, no frame.
  if (content.layout === 'drawn') {
    if (content.figure) figure({ ...content, paragraphs: [] }, { x: 0, y: 0, w: S.width, h: S.height }, p, ctx);
    if (content.paragraphs.length || content.bullets.length || content.columns.length || content.stats.length || content.table || content.chart || content.quote !== undefined || content.callout !== undefined) p.problems.push({ code: 'slide-layout', message: 'a drawn slide shows its picture alone; move its words into the picture, or to Notes:' });
    return { id: content.id, width: S.width, height: S.height, items: p.items, problems: p.problems };
  }
  switch (content.layout) {
    case 'cover':
      cover(content, area, p, parts);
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
      const head = titled(content, area, p, parts);
      const body = content.callout !== undefined ? callout(content.callout, head, p, parts) : head;
      if (content.layout === 'columns') columns(content, body, p, parts);
      else if (content.layout === 'view' || content.layout === 'picture') figure(content, body, p, ctx);
      else if (content.layout === 'stats') stats(content, body, p, parts);
      else if (content.layout === 'chart') chart(content, body, p);
      else if (content.layout === 'table') table(content, body, p);
      else flow(content.paragraphs, content.bullets, body, p, S.body, S.bullet, S.sub);
    }
  }
  if (content.callout !== undefined && ['cover', 'section', 'statement', 'quote'].includes(content.layout)) p.problems.push({ code: 'slide-layout', message: `a ${content.layout} slide draws no callout; give the > line a slide with a title and a body, or make it the slide's quote` });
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

/** The title at the top of a content slide, on the style's band and over its rule; answers the room under them. */
function titled(c: SlideContent, area: Region, p: Placer, parts: SlideParts): Region {
  const t = p.wrap('title', c.title, S.title, 'semibold', area.w, S.titleLine, S.titleLines);
  let bottom = area.y + t.height;
  const rule = parts.rule ? { y: bottom + S.ruleGap, w: Math.min(parts.rule.w, area.w), h: parts.rule.h } : undefined;
  if (rule) bottom = rule.y + rule.h;
  // The band runs edge to edge from the slide's top to a little under the title and its rule.
  if (parts.band) {
    p.items.push({ kind: 'panel', role: 'band', x: 0, y: 0, w: S.width, h: bottom + S.bandPad, radius: 0 });
    bottom += S.bandPad;
  }
  p.text(area.x, area.y, t, S.title, 'semibold', parts.band ? 'band' : 'ink', 'start', 'title');
  if (rule) p.items.push({ kind: 'panel', role: 'rule', x: area.x, y: rule.y, w: rule.w, h: rule.h, radius: 0 });
  const top = bottom + S.titleGap;
  return { x: area.x, y: top, w: area.w, h: area.y + area.h - top };
}

/** A callout at the foot of the body: its words on its fill, beside a bar; answers the room left above it. */
function callout(said: string, r: Region, p: Placer, parts: SlideParts): Region {
  const inner = r.w - S.calloutPadX * 2 - S.calloutBar - S.calloutBarGap;
  const t = p.wrap('callout', said, S.callout, 'medium', inner, S.calloutLine, S.calloutLines);
  const h = t.height + S.calloutPadY * 2;
  const y = r.y + r.h - h;
  p.items.push({ kind: 'panel', role: 'callout', x: r.x, y, w: r.w, h, radius: parts.callout?.radius ?? S.calloutRadius });
  p.items.push({ kind: 'panel', role: 'bar', x: r.x + S.calloutPadX, y: y + S.calloutPadY, w: S.calloutBar, h: t.height, radius: S.calloutBar / 2 });
  p.text(r.x + S.calloutPadX + S.calloutBar + S.calloutBarGap, y + S.calloutPadY, t, S.callout, 'medium', 'callout');
  return { x: r.x, y: r.y, w: r.w, h: Math.max(0, r.h - h - S.calloutGap) };
}

function cover(c: SlideContent, full: Region, p: Placer, parts: SlideParts): void {
  // The style's picture fills the right half, or the whole cover behind the words.
  const pic = parts.cover?.picture;
  if (pic) p.items.push(pic.place === 'full' ? { kind: 'art', x: 0, y: 0, w: S.width, h: S.height } : { kind: 'art', x: S.width / 2, y: 0, w: S.width / 2, h: S.height });
  const area = pic?.place === 'right' ? { ...full, w: S.width / 2 - S.padX * 2 } : full;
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

/** Columns side by side, each under an accent rule, or each in a card of the same height where the style draws cards. */
function columns(c: SlideContent, r: Region, p: Placer, parts: SlideParts): void {
  const cols = c.columns.slice(0, S.maxColumns);
  if (c.columns.length > S.maxColumns) p.crowded('columns', c.columns.length, S.maxColumns);
  let top = r.y;
  if (c.paragraphs.length) top += flow(c.paragraphs, [], r, p, S.body, S.bullet, S.sub) + S.paraGap;
  const w = (r.w - S.columnGap * (cols.length - 1)) / Math.max(1, cols.length);
  const pad = parts.card ? S.cardPad : 0;
  const start = p.items.length;
  let deepest = top;
  cols.forEach((col, i) => {
    const x = r.x + i * (w + S.columnGap) + pad;
    const cw = w - pad * 2;
    let y = top + pad;
    if (!parts.card) {
      p.items.push({ kind: 'rule', x, y: top, w, h: S.columnRule, tone: 'accent' });
      y += S.columnRule + S.columnRuleGap;
    }
    if (col.heading) {
      const head = p.wrap(`heading of column ${i + 1}`, col.heading, S.columnHead, 'semibold', cw, S.columnHeadLine, S.titleLines);
      y += p.text(x, y, head, S.columnHead, 'semibold', 'ink') + S.columnHeadGap;
    }
    y += flow(col.paragraphs, col.bullets, { x, y, w: cw, h: r.y + r.h - y - pad }, p, S.column, S.column, S.column, S.columnLine);
    deepest = Math.max(deepest, y);
  });
  // Every card is as tall as the fullest column, and goes under the words.
  if (parts.card) {
    const h = Math.min(r.y + r.h, deepest - S.bulletGap + pad) - top;
    p.items.splice(start, 0, ...cols.map((_c, i) => ({ kind: 'panel' as const, role: 'card' as const, x: r.x + i * (w + S.columnGap), y: top, w, h, radius: parts.card!.radius })));
  }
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

/** Numbers side by side at one size, each under an accent rule, or each in a card where the style draws cards. */
function stats(c: SlideContent, r: Region, p: Placer, parts: SlideParts): void {
  const list = c.stats.slice(0, S.maxStats);
  if (c.stats.length > S.maxStats) p.crowded('numbers', c.stats.length, S.maxStats);
  if (!list.length) return;
  const pad = parts.card ? S.cardPad : 0;
  const w = (r.w - S.statGap * (list.length - 1)) / list.length;
  const inner = w - pad * 2;
  // The numbers share one size: the largest at which the widest fits its column, down to a floor.
  const widest = Math.max(...list.map((s) => p.fit(s.value, S.stat, 'semibold', UNBOUNDED, 1, S.statLine).width));
  const size = Math.max(S.statMin, Math.min(S.stat, Math.floor((S.stat * inner) / Math.max(1, widest))));
  const placed = list.map((s, i) => {
    const value = p.fit(s.value, size, 'semibold', UNBOUNDED, 1, S.statLine);
    if (value.width > inner) p.over(`number ${i + 1}`, s.value, inner / value.width);
    return { value, label: p.wrap(`label of number ${i + 1}`, s.label, S.statLabel, 'regular', inner, S.statLabelLine, S.titleLines + 1) };
  });
  const h = Math.max(...placed.map((s) => s.value.height + S.statLabelGap + s.label.height));
  const y = r.y + Math.max(0, (r.h - h) / 2);
  placed.forEach((s, i) => {
    const x = r.x + i * (w + S.statGap);
    if (parts.card) p.items.push({ kind: 'panel', role: 'card', x, y: y - pad, w, h: h + pad * 2, radius: parts.card.radius });
    else p.items.push({ kind: 'rule', x, y: y - S.columnRuleGap, w, h: S.columnRule, tone: 'accent' });
    p.text(x + pad, y, s.value, size, 'semibold', 'ink');
    p.text(x + pad, y + s.value.height + S.statLabelGap, s.label, S.statLabel, 'regular', 'muted');
  });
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
