/**
 * A placed slide as SVG, and a deck drawn whole: its slides stacked for the
 * viewer, or a contact sheet of every slide for an agent to look at once.
 * The look comes from the theme alone; a slide carries no color of its own.
 */
import { RULES, type SlideFigure, type SlideFrame, type SlideItem, type SlideTone } from '@vantage/layout';
import { esc } from '../svg.ts';
import type { Theme } from '../theme.ts';

const S = RULES.slide;
const WEIGHT = { regular: 400, medium: 500, semibold: 600 } as const;

/** Draws the picture a figure shows into a box: a view's own SVG, or a picture's address. Undefined draws an empty frame. */
export type FigureDraw = (figure: SlideFigure) => { readonly svg: string } | { readonly href: string } | undefined;

function tone(theme: Theme, t: SlideTone): string {
  return t === 'accent' ? theme.accent : t === 'muted' ? theme.muted : theme.ink;
}

/** One slide's SVG, its ids kept apart from any other slide's by `key`; `logo` is the style's logo as an address a picture draws from. A brand face's rules go in once, where the slide is shown alone or the deck whole. */
export function drawSlide(frame: SlideFrame, theme: Theme, figure: FigureDraw, key: string, logo?: string, fontCss = ''): string {
  const parts = frame.items.map((it) => drawItem(it, theme, figure, key, logo));
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${frame.width}" height="${frame.height}" viewBox="0 0 ${frame.width} ${frame.height}" data-slide="${esc(frame.id)}"><style>${fontCss}text{font-family:${theme.fontFamily};}</style><rect width="${frame.width}" height="${frame.height}" fill="${theme.canvas}"/>${parts.join('')}</svg>`;
}

function drawItem(it: SlideItem, theme: Theme, figure: FigureDraw, key: string, logo: string | undefined): string {
  switch (it.kind) {
    case 'text': {
      const lh = it.text.lineHeight;
      // The baseline sits where the line box centres a capital, so the text's top is the box's top.
      const first = (lh - it.size) / 2 + it.size * 0.8;
      return it.text.lines
        .map((l, i) => `<text x="${r(it.x)}" y="${r(it.y + first + i * lh)}" font-size="${it.size}" font-weight="${WEIGHT[it.weight]}" fill="${tone(theme, it.tone)}"${it.anchor === 'start' ? '' : ` text-anchor="${it.anchor}"`}>${esc(l)}</text>`)
        .join('');
    }
    case 'rule':
      return `<rect x="${r(it.x)}" y="${r(it.y)}" width="${r(it.w)}" height="${r(it.h)}" fill="${tone(theme, it.tone)}"/>`;
    case 'dot':
      return `<circle cx="${r(it.x)}" cy="${r(it.y)}" r="${it.r}" fill="${tone(theme, it.tone)}"/>`;
    case 'logo':
      return logo ? `<image x="${r(it.x)}" y="${r(it.y)}" width="${r(it.w)}" height="${r(it.h)}" href="${esc(logo)}" preserveAspectRatio="xMidYMid meet"/>` : '';
    case 'cell':
      return `<rect x="${r(it.x)}" y="${r(it.y)}" width="${r(it.w)}" height="${r(it.h)}" fill="${it.head ? theme.headFill : 'none'}" stroke="${theme.rule}"/>`;
    case 'bar':
      return `<rect x="${r(it.x)}" y="${r(it.y)}" width="${r(it.w)}" height="${r(it.h)}" fill="${tone(theme, it.tone)}"/>`;
    case 'line':
      return `<polyline points="${it.points.map((p) => `${r(p.x)},${r(p.y)}`).join(' ')}" fill="none" stroke="${tone(theme, it.tone)}" stroke-width="${S.chartStroke}" stroke-linejoin="round" stroke-linecap="round"/>`;
    case 'figure': {
      const drawn = figure(it.figure);
      if (!drawn) return `<rect x="${r(it.x)}" y="${r(it.y)}" width="${r(it.w)}" height="${r(it.h)}" fill="none" stroke="${theme.rule}" stroke-dasharray="8 8"/>`;
      if ('href' in drawn) return `<image x="${r(it.x)}" y="${r(it.y)}" width="${r(it.w)}" height="${r(it.h)}" href="${esc(drawn.href)}" preserveAspectRatio="xMidYMid meet"><title>${esc(it.figure.alt)}</title></image>`;
      return nest(drawn.svg, it.x, it.y, it.w, it.h, `${key}-f`);
    }
  }
}

function r(n: number): number {
  return Math.round(n * 100) / 100;
}

/** An SVG placed in a box: its root takes the box, and every id it defines takes a prefix, so two pictures on one sheet never share a marker or a clip. */
export function nest(svg: string, x: number, y: number, w: number, h: number, prefix: string): string {
  const body = svg.replace(/^<\?xml[^>]*>\s*/, '');
  const ids = new Set([...body.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!));
  let out = body;
  if (ids.size) {
    out = out.replace(/\bid="([^"]+)"/g, (_m, id: string) => `id="${prefix}-${id}"`);
    out = out.replace(/url\(#([^)]+)\)/g, (m, id: string) => (ids.has(id) ? `url(#${prefix}-${id})` : m));
    out = out.replace(/(\b(?:xlink:)?href)="#([^"]+)"/g, (m, attr: string, id: string) => (ids.has(id) ? `${attr}="#${prefix}-${id}"` : m));
  }
  return out.replace(/^<svg\b([^>]*)>/, (_m, attrs: string) => {
    const kept = attrs.replace(/\s(?:x|y|width|height|preserveAspectRatio)="[^"]*"/g, '');
    return `<svg x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" preserveAspectRatio="xMidYMid meet"${kept}>`;
  });
}

/** Every slide, top to bottom, as the viewer shows a deck; `tops` says where each begins. */
export function stackSlides(slides: readonly string[], theme: Theme, fontCss = ''): { svg: string; width: number; height: number; tops: number[] } {
  const tops = slides.map((_s, i) => i * (S.height + S.stackGap));
  const height = Math.max(S.height, slides.length * (S.height + S.stackGap) - S.stackGap);
  const body = slides.map((s, i) => nest(s, 0, tops[i]!, S.width, S.height, `s${i}`)).join('');
  return { svg: wrap(S.width, height, body, theme, fontCss), width: S.width, height, tops };
}

/** The first slide alone, as a card in the workspace shows a deck (VAN-3041). */
export function coverSlide(slide: string, theme: Theme, fontCss = ''): string {
  return wrap(S.width, S.height, nest(slide, 0, 0, S.width, S.height, 's0'), theme, fontCss);
}

/** Every slide small, in columns, each captioned with its number and id: the whole deck in one look. */
export function deckSheet(slides: readonly { readonly svg: string; readonly caption: string }[], theme: Theme, fontCss = ''): { svg: string; width: number; height: number } {
  const cols = Math.min(S.sheetColumns, Math.max(1, slides.length));
  const w = S.sheetW, h = (S.sheetW * S.height) / S.width;
  const cellH = S.sheetCaptionH + h;
  const rows = Math.ceil(slides.length / cols);
  const width = S.sheetPad * 2 + cols * w + (cols - 1) * S.sheetGap;
  const height = S.sheetPad * 2 + rows * cellH + Math.max(0, rows - 1) * S.sheetGap;
  const body = slides
    .map((s, i) => {
      const x = S.sheetPad + (i % cols) * (w + S.sheetGap);
      const y = S.sheetPad + Math.floor(i / cols) * (cellH + S.sheetGap);
      return `<text x="${x}" y="${y + S.sheetCaption}" font-size="${S.sheetCaption}" font-weight="${WEIGHT.semibold}" fill="${theme.ink}">${esc(s.caption)}</text><rect x="${x}" y="${y + S.sheetCaptionH}" width="${w}" height="${r(h)}" fill="none" stroke="${theme.rule}"/>${nest(s.svg, x, y + S.sheetCaptionH, w, h, `s${i}`)}`;
    })
    .join('');
  return { svg: wrap(width, height, body, theme, fontCss), width, height };
}

function wrap(width: number, height: number, body: string, theme: Theme, fontCss: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><style>${fontCss}text{font-family:${theme.fontFamily};}</style><rect width="${width}" height="${height}" fill="${theme.canvas}"/>${body}</svg>`;
}
