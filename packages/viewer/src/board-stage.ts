/**
 * Where things are on a whiteboard's picture (VAN-3056): a pointer's place
 * on the board, a mark's place on the screen, and the picture moved by hand
 * while a drag is under way, its arrows drawn along with it. A mark is
 * written where its corner is on the board; the picture's own corner moves
 * as the board grows, so everything here speaks in the board's points.
 */
import { arrowLine, besides } from '@vantage/layout/board-line';
import type { BoardState } from '@vantage/model/resolved';
import type { App } from './app.ts';
import type { BundleView } from './bundle.ts';

export interface Spot {
  readonly x: number;
  readonly y: number;
}
export interface Place extends Spot {
  readonly w: number;
  readonly h: number;
}

export const middle = (p: Place): Spot => ({ x: p.x + p.w / 2, y: p.y + p.h / 2 });
export const meets = (a: Place, b: Place): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** The place between two corners, whichever way it was drawn. */
export const between = (a: Spot, b: Spot): Place => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

export class BoardStage {
  constructor(private readonly app: App) {}

  get svg(): SVGSVGElement | null {
    return this.app.main.querySelector<SVGSVGElement>('.v-stage > svg');
  }

  private get drawn(): BundleView | undefined {
    return this.app.context.drawn;
  }

  private get origin(): Spot {
    return this.drawn?.board?.origin ?? { x: 0, y: 0 };
  }

  /** Screen pixels to one of the board's. */
  get scale(): number {
    return this.svg?.getScreenCTM()?.a ?? 1;
  }

  /** The board's point under a place on the screen. */
  spot(clientX: number, clientY: number): Spot {
    const m = this.svg?.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x + this.origin.x, y: p.y + this.origin.y };
  }

  /** Where a place on the board is on the screen. */
  screen(p: Place): DOMRect {
    const m = this.svg?.getScreenCTM();
    if (!m) return new DOMRect();
    const at = new DOMPoint(p.x - this.origin.x, p.y - this.origin.y).matrixTransform(m);
    return new DOMRect(at.x, at.y, p.w * m.a, p.h * m.a);
  }

  /** Where a mark is, as drawn. */
  place(id: string): Place | undefined {
    const b = this.drawn?.boxes.find((x) => x.id === id);
    return b && { x: b.x + this.origin.x, y: b.y + this.origin.y, w: b.w, h: b.h };
  }

  /** The middle of what the reader sees of the board. */
  get centre(): Spot {
    const r = this.app.main.getBoundingClientRect();
    return this.spot(r.left + r.width / 2, r.top + r.height / 2);
  }

  /** The mark or arrow under the pointer. */
  under(target: EventTarget | null): { readonly mark?: string; readonly arrow?: string } {
    if (!(target instanceof Element)) return {};
    const mark = target.closest('.v-stage > svg .v-box')?.getAttribute('data-id');
    if (mark) return { mark };
    const arrow = target.closest('.v-stage > svg .v-edge')?.getAttribute('data-id');
    return arrow ? { arrow } : {};
  }

  /** The mark at a place on the screen, whatever holds the pointer. */
  markAt(clientX: number, clientY: number): string | undefined {
    const at = this.spot(clientX, clientY);
    return this.drawn?.boxes.findLast((b) => {
      const p = this.place(b.id)!;
      return at.x >= p.x && at.y >= p.y && at.x <= p.x + p.w && at.y <= p.y + p.h;
    })?.id;
  }

  /** Moves marks on the picture by hand, and draws the arrows that name them where they now run. */
  shift(board: BoardState, ids: ReadonlySet<string>, dx: number, dy: number): void {
    const svg = this.svg;
    if (!svg || !this.drawn) return;
    const places = new Map(board.marks.flatMap((m) => {
      const p = this.place(m.id);
      if (!p) return [];
      const rect = ids.has(m.id) ? { ...p, x: p.x + dx, y: p.y + dy } : p;
      return [[m.id, { rect, shape: m.shape }] as const];
    }));
    for (const id of ids) {
      const p = places.get(id)?.rect;
      if (p) svg.querySelector(`.v-box[data-id="${CSS.escape(id)}"]`)?.setAttribute('transform', `translate(${p.x - this.origin.x},${p.y - this.origin.y})`);
    }
    const beside = besides(board.arrows);
    for (const a of board.arrows) {
      if (![a.from, a.to].some((e) => typeof e === 'string' && ids.has(e))) continue;
      const g = svg.querySelector<SVGGElement>(`.v-edge[data-id="${CSS.escape(a.id)}"]`);
      const line = arrowLine(a, places, beside.get(a.id));
      if (!g || !line) continue;
      const [p, q] = line.map((v) => ({ x: v.x - this.origin.x, y: v.y - this.origin.y })) as [Spot, Spot];
      for (const path of g.querySelectorAll('.v-edge-hit,.v-edge-line')) path.setAttribute('d', `M${p.x} ${p.y}L${q.x} ${q.y}`);
      const label = g.querySelector<SVGGElement>('.v-label'), paper = label?.querySelector('rect');
      if (!label || !paper) continue;
      const [w, h] = [Number(paper.getAttribute('width')), Number(paper.getAttribute('height'))];
      const along = this.along(label, a.id);
      label.setAttribute('transform', `translate(${p.x + (q.x - p.x) * along - w / 2},${p.y + (q.y - p.y) * along - h / 2})`);
    }
  }

  /** How far along its line an arrow's words were drawn, kept as the line moves. */
  private along(label: SVGGElement, id: string): number {
    const kept = label.dataset['along'];
    if (kept !== undefined) return Number(kept);
    const e = this.drawn?.edges.find((x) => x.id === id);
    const at = /translate\(([-\d.]+),([-\d.]+)\)/.exec(label.getAttribute('transform') ?? '');
    const paper = label.querySelector('rect');
    const d = /M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)/.exec(label.parentElement?.querySelector('.v-edge-line')?.getAttribute('d') ?? '');
    let along = 0.5;
    if (e && at && paper && d) {
      const [x, y] = [Number(at[1]) + Number(paper.getAttribute('width')) / 2, Number(at[2]) + Number(paper.getAttribute('height')) / 2];
      const [x0, y0, x1, y1] = d.slice(1).map(Number) as [number, number, number, number];
      const len = (x1 - x0) ** 2 + (y1 - y0) ** 2;
      if (len) along = ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / len;
    }
    label.dataset['along'] = String(along);
    return along;
  }
}
