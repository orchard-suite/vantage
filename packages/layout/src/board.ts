/**
 * A whiteboard's picture (VAN-3056). People lay out a board, so nothing
 * here moves a mark: each is drawn where its file puts it, and the picture
 * is cut to what the board holds. Only an arrow's ends are worked out, from
 * the marks they name.
 */
import { markKind, markName } from '@vantage/model/resolved';
import type { BoardMark, ResolvedBoardView } from '@vantage/model';
import { arrowLine, besides } from './board-line.ts';
import type { Point, Rect } from './geometry.ts';
import { measureQuality } from './metrics.ts';
import { DEFAULT_STYLE, RULES, type LayoutStyle } from './style.ts';
import { syntheticNode } from './synthetic.ts';
import { textWidth, wrapText, type FontWeight } from './text/measure.ts';
import type { EdgeLabel, Layout, LayoutBox, LayoutEdge, TextBlock } from './types.ts';

const B = RULES.board;

/** A word too long for the width, such as a web address, broken where it must be. */
function broken(line: string, size: number, weight: FontWeight, width: number): string {
  return line.split(' ').map((word) => {
    if (textWidth(word, size, weight) <= width) return word;
    let out = '', run = '';
    for (const ch of word) {
      if (run && textWidth(run + ch, size, weight) > width) {
        out += `${run} `;
        run = '';
      }
      run += ch;
    }
    return out + run;
  }).join(' ');
}

/** Words wrapped to a width, each line a person broke kept. */
function wrapped(words: string, size: number, weight: FontWeight, width: number): { lines: string[]; height: number; lineHeight: number } {
  const lines = words.replace(/\n+$/, '').split('\n').flatMap((p) => (p.trim() ? [...wrapText(broken(p, size, weight, width), size, weight, width, Number.POSITIVE_INFINITY, B.line).lines] : ['']));
  const lineHeight = Math.round(size * B.line * 100) / 100;
  return { lines, height: lines.length * lineHeight, lineHeight };
}

/** How tall a note is: what its file says, or more when its words need it. */
export function noteSize(words: string, width: number, height: number, withItem: boolean): { w: number; h: number } {
  const text = wrapped(words, B.note.size, 'regular', width - B.note.pad * 2);
  return { w: width, h: Math.max(height, Math.ceil(text.height + B.note.pad * 2 + (withItem ? B.note.foot : 0))) };
}

/** Where a mark is on its board. */
export function markRect(m: BoardMark): Rect {
  const [x, y] = m.at;
  switch (markKind(m)) {
    case 'note':
      return { x, y, ...noteSize(m.note!, m.size?.[0] ?? B.note.w, m.size?.[1] ?? B.note.h, m.item !== undefined) };
    case 'text': {
      const size = m.heading ? B.text.heading : B.text.size;
      const weight = m.heading ? 'semibold' : 'regular';
      const w = m.size?.[0] ?? Math.min(B.text.w, Math.max(B.min.w, ...m.text!.split('\n').map((l) => Math.ceil(textWidth(l, size, weight)) + B.text.pad * 2 + 1)));
      return { x, y, w, h: Math.max(m.size?.[1] ?? 0, Math.ceil(wrapped(m.text!, size, weight, w - B.text.pad * 2).height + B.text.pad * 2)) };
    }
    case 'shape':
      return { x, y, w: m.size?.[0] ?? B.shape.w, h: m.size?.[1] ?? B.shape.h };
    case 'picture':
      return { x, y, w: m.size?.[0] ?? B.picture.w, h: m.size?.[1] ?? B.picture.h };
    case 'embed':
      return { x, y, w: m.size?.[0] ?? B.embed.w, h: m.size?.[1] ?? B.embed.h };
  }
}

export interface BoardFrame {
  /** The board's point the picture's top left corner shows. */
  readonly origin: Point;
  readonly width: number;
  readonly height: number;
}

/** What part of a board its picture shows: all it holds, and a margin. */
export function boardFrame(view: Pick<ResolvedBoardView, 'marks' | 'arrows'>, style: LayoutStyle = DEFAULT_STYLE): BoardFrame {
  const rects = view.marks.map(markRect);
  const points = view.arrows.flatMap((a) => [a.from, a.to].flatMap((e) => (typeof e === 'string' ? [] : [{ x: e[0], y: e[1] }])));
  if (!rects.length && !points.length) return { origin: { x: 0, y: 0 }, width: B.empty.w, height: B.empty.h };
  const x0 = Math.min(...rects.map((r) => r.x), ...points.map((p) => p.x)), y0 = Math.min(...rects.map((r) => r.y), ...points.map((p) => p.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.w), ...points.map((p) => p.x)), y1 = Math.max(...rects.map((r) => r.y + r.h), ...points.map((p) => p.y));
  const pad = style.canvasPad;
  return { origin: { x: x0 - pad, y: y0 - pad }, width: Math.ceil(x1 - x0 + pad * 2), height: Math.ceil(y1 - y0 + pad * 2) };
}

const NO_WORDS: TextBlock = { lines: [], size: B.note.size, weight: 'regular', x: 0, y: 0, lineHeight: 0, anchor: 'start' };

function boxOf(m: BoardMark, frame: BoardFrame): LayoutBox {
  const at = markRect(m);
  const r = { x: at.x - frame.origin.x, y: at.y - frame.origin.y, w: at.w, h: at.h };
  const kind = markKind(m);
  const color = m.color ?? (kind === 'note' ? 'amber' : kind === 'embed' || kind === 'text' ? 'slate' : 'blue');
  const base = { id: m.id, kind: 'leaf' as const, depth: 0, iconOnly: false, node: syntheticNode(m.id, markName(m), { typeName: kind, color }), ...r };
  switch (kind) {
    case 'note': {
      const t = wrapped(m.note!, B.note.size, 'regular', r.w - B.note.pad * 2);
      const name: TextBlock = { lines: t.lines, size: B.note.size, weight: 'regular', x: B.note.pad, y: B.note.pad, lineHeight: t.lineHeight, anchor: 'start' };
      const item: TextBlock[] = m.item === undefined ? [] : [{ lines: [m.item], size: B.note.small, weight: 'medium', x: B.note.pad, y: r.h - B.note.foot + (B.note.foot - B.note.small) / 2 - 1, lineHeight: B.note.small, anchor: 'start' }];
      return { ...base, shape: 'box', frame: 'box', name, texts: item };
    }
    case 'shape': {
      const t = m.text ? wrapped(m.text, B.shape.size, 'medium', (m.shape === 'diamond' ? r.w / 2 : m.shape === 'ellipse' ? r.w * 0.75 : r.w) - B.shape.pad * 2) : undefined;
      return { ...base, shape: m.shape!, frame: 'box', name: t ? { lines: t.lines, size: B.shape.size, weight: 'medium', x: r.w / 2, y: (r.h - t.height) / 2, lineHeight: t.lineHeight, anchor: 'middle' } : NO_WORDS };
    }
    case 'text': {
      const size = m.heading ? B.text.heading : B.text.size, weight = m.heading ? ('semibold' as const) : ('regular' as const);
      const t = wrapped(m.text!, size, weight, r.w - B.text.pad * 2);
      return { ...base, shape: 'box', frame: 'none', name: { lines: t.lines, size, weight, x: B.text.pad, y: B.text.pad, lineHeight: t.lineHeight, anchor: 'start' } };
    }
    case 'picture':
      return { ...base, shape: 'box', frame: 'none', name: NO_WORDS, image: { href: m.picture!, x: 0, y: 0, w: r.w, h: r.h } };
    case 'embed': {
      const line = (words: string, size: number, weight: 'regular' | 'medium', y: number): TextBlock => ({ lines: wrapText(words, size, weight, r.w - B.embed.pad * 2, 1).lines, size, weight, x: B.embed.pad, y, lineHeight: size * B.line, anchor: 'start' });
      const name = line(m.title ?? m.embed!, B.shape.size, 'medium', B.embed.pad);
      return { ...base, shape: 'rounded', frame: 'box', name, ...(m.title === undefined ? {} : { subtitle: line(m.embed!, B.note.small, 'regular', B.embed.pad + name.lineHeight) }) };
    }
  }
}

/** An arrow's words, on its middle; one that shares both ends with another has them nearer its start, where the other's are not. */
function labelOf(words: string, [a, b]: readonly [Point, Point], shared: boolean, style: LayoutStyle): EdgeLabel {
  const along = shared ? B.sharedLabel : 0.5;
  const size = style.labelSize;
  const t = wrapText(words, size, 'regular', B.labelWidth, B.labelLines);
  const w = Math.max(...t.lines.map((l) => textWidth(l, size))) + B.labelPad * 2, h = t.height + B.labelPad;
  return { text: words, lines: t.lines, size, x: a.x + (b.x - a.x) * along - w / 2, y: a.y + (b.y - a.y) * along - h / 2, w, h };
}

export function layoutBoardView(view: ResolvedBoardView, style: LayoutStyle = DEFAULT_STYLE): Layout {
  const frame = boardFrame(view, style);
  const marks = new Map(view.marks.map((m) => [m.id, { rect: markRect(m), shape: m.shape }]));
  const boxes = view.marks.map((m) => boxOf(m, frame));
  const beside = besides(view.arrows);
  const edges = view.arrows.flatMap((a): LayoutEdge[] => {
    const line = arrowLine(a, marks, beside.get(a.id));
    if (!line) return [];
    const [p, q] = line.map((v) => ({ x: v.x - frame.origin.x, y: v.y - frame.origin.y })) as [Point, Point];
    const from = typeof a.from === 'string' ? a.from : '', to = typeof a.to === 'string' ? a.to : '';
    const both = a.both ?? false;
    return [{
      id: a.id, relation: { id: a.id, from, to, kind: 'sync', via: [], tags: [], both, weight: 1, style: 'straight', ...(a.color === undefined ? {} : { color: a.color }), ...(a.label === undefined ? {} : { label: a.label }) },
      from, to, kind: 'sync', points: [p, q], both, bundled: 1, members: [`${from}>${to}`], reversed: false, style: 'straight', ...(a.label ? { label: labelOf(a.label, [p, q], !!beside.get(a.id), style) } : {}),
    }];
  });
  // The marks sit where a person put them, so the engine has no say on the picture and no score to give it.
  return { viewId: view.id, title: view.title, width: frame.width, height: frame.height, boxes, edges, metrics: { ...measureQuality([], [], 1, 1), boxes: boxes.length, edges: edges.length, notes: [] } };
}
