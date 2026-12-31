/** Where an arrow on a whiteboard runs (VAN-3056): from the edge of one mark to the edge of the other. It measures no words, so a browser redraws a line while a hand still moves the mark. */
import type { NamedArrow } from '@vantage/model';
import type { Point, Rect } from './geometry.ts';
import { RULES } from './style.ts';

/** A mark as a line meets it. */
export interface LineEnd {
  readonly rect: Rect;
  readonly shape?: string | undefined;
}

const middle = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Where a line from inside a mark, at `at`, toward `to` leaves the mark's outline. */
function leaves({ rect: r, shape }: LineEnd, at: Point, to: Point): Point {
  const dx = to.x - at.x, dy = to.y - at.y;
  if (!dx && !dy) return at;
  const c = middle(r), rx = r.w / 2, ry = r.h / 2;
  const px = at.x - c.x, py = at.y - c.y;
  let t: number;
  if (shape === 'ellipse') {
    const a = (dx / rx) ** 2 + (dy / ry) ** 2, half = (px * dx) / rx ** 2 + (py * dy) / ry ** 2, k = (px / rx) ** 2 + (py / ry) ** 2 - 1;
    t = (-half + Math.sqrt(Math.max(0, half * half - a * k))) / a;
  } else if (shape === 'diamond') {
    t = Math.min(...[1, -1].flatMap((sx) => [1, -1].map((sy) => {
      const d = (sx * dx) / rx + (sy * dy) / ry;
      return d > 0 ? (1 - (sx * px) / rx - (sy * py) / ry) / d : Number.POSITIVE_INFINITY;
    })));
  } else {
    t = Math.min(dx ? ((dx > 0 ? rx : -rx) - px) / dx : Number.POSITIVE_INFINITY, dy ? ((dy > 0 ? ry : -ry) - py) / dy : Number.POSITIVE_INFINITY);
  }
  return { x: at.x + dx * t, y: at.y + dy * t };
}

/** An arrow's line, from the edge of one mark to the edge of the other; `beside` sets it off the line between their middles. */
export function arrowLine(a: Pick<NamedArrow, 'from' | 'to'>, marks: { get(id: string): LineEnd | undefined }, beside = 0): readonly [Point, Point] | undefined {
  const end = (e: NamedArrow['from']): { at: Point; on?: LineEnd } | undefined => {
    if (typeof e !== 'string') return { at: { x: e[0], y: e[1] } };
    const on = marks.get(e);
    return on && { at: middle(on.rect), on };
  };
  const p = end(a.from), q = end(a.to);
  if (!p || !q) return undefined;
  const dx = q.at.x - p.at.x, dy = q.at.y - p.at.y, len = Math.hypot(dx, dy);
  if (!len) return undefined;
  const off = { x: (-dy / len) * beside, y: (dx / len) * beside };
  const from = { x: p.at.x + (p.on ? off.x : 0), y: p.at.y + (p.on ? off.y : 0) };
  const to = { x: q.at.x + (q.on ? off.x : 0), y: q.at.y + (q.on ? off.y : 0) };
  return [p.on ? leaves(p.on, from, to) : from, q.on ? leaves(q.on, to, from) : to];
}

/** How far each arrow is set off the line between its marks, so those that share both ends lie side by side. */
export function besides(arrows: readonly NamedArrow[]): Map<string, number> {
  const pairs = new Map<string, NamedArrow[]>();
  for (const a of arrows) {
    if (typeof a.from !== 'string' || typeof a.to !== 'string') continue;
    const key = [a.from, a.to].sort().join(' ');
    pairs.set(key, [...(pairs.get(key) ?? []), a]);
  }
  const out = new Map<string, number>();
  for (const same of pairs.values()) {
    const first = same[0]!.from;
    same.forEach((a, i) => {
      const step = (i - (same.length - 1) / 2) * RULES.board.beside;
      // Off to the same side of the page, whichever way the arrow points.
      out.set(a.id, a.from === first ? step : -step);
    });
  }
  return out;
}
