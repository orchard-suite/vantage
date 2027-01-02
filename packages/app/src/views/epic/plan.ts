/**
 * What every picture of an epic's place is drawn from (VAN-3181): the
 * epics in their order (epic-graph.ts) with each part's area of the
 * product, and the marks all the pictures share: one square for one part,
 * a ring for an epic, and one color for where either stands.
 */
import { EpicGraph, type EpicMap, type EpicNode, type EpicRoute, type Stand } from '../../../../hub/src/web/epic-graph.ts';

/** One part of an epic as a square. */
export interface Square {
  readonly epic: string;
  readonly at: Stand;
  /** Its area of the product and its feature, by name; empty where nobody said. */
  readonly area: string;
  readonly feature: string;
  readonly title: string;
}

export const SIDES: readonly Stand[] = ['shipped', 'working', 'later'];
/** What a part's square is called, in small letters for a count. */
export const COUNTED: Readonly<Record<Stand, string>> = { shipped: 'shipped', working: 'under way', later: 'to do' };
/** What an epic with no parts to count is called. */
export const STANDS: Readonly<Record<Stand, string>> = { shipped: 'Shipped', working: 'Under way', later: 'Not started' };

/** An element with its class and what it holds. */
export function el(tag: string, cls?: string, ...kids: readonly (Node | string | false | undefined)[]): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids.filter((k): k is Node | string => k !== undefined && k !== false));
  return e;
}

/** A link to an epic that its hover card knows by its key. */
export function link(n: EpicNode, cls: string, ...kids: Parameters<typeof el>[2][]): HTMLAnchorElement {
  const a = el('a', cls, ...kids) as HTMLAnchorElement;
  a.href = n.url;
  a.dataset['epic'] = n.key;
  return a;
}

/** One shape of a drawing. */
function shape(tag: 'svg' | 'path' | 'circle', at: Readonly<Record<string, string | number>>): SVGElement {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(at)) e.setAttribute(k, `${v}`);
  return e;
}
/** One line of a drawing. */
export const path = (cls: string, d: string): SVGElement => shape('path', { class: cls, d });
/** A drawing of shapes, which no reader hears. */
export function svg(cls: string, width: number | string, height: number, shapes: readonly SVGElement[], box?: string): SVGElement {
  const e = shape('svg', { class: cls, width, height, ...(box ? { viewBox: box } : {}), 'aria-hidden': 'true' });
  e.append(...shapes);
  return e;
}

export const place = (e: HTMLElement, at: Readonly<Partial<Record<'left' | 'top' | 'width' | 'height', number>>>): HTMLElement => {
  for (const [k, v] of Object.entries(at)) e.style.setProperty(k, `${v}px`);
  return e;
};

const total = (ns: readonly number[]): number => ns.reduce((a, b) => a + b, 0);

export class Plan {
  readonly g: EpicGraph;
  readonly here: string;
  /** The epic's own program, and the epics of it in their order. */
  readonly space: string;
  readonly mine: readonly string[];
  /** The epics of other programs on its way. */
  readonly foreign: readonly string[];
  private readonly squares = new Map<string, readonly Square[]>();
  private readonly pen: CanvasRenderingContext2D | null;

  constructor(
    map: EpicMap,
    readonly route: EpicRoute,
    font: string,
  ) {
    this.g = new EpicGraph(map);
    this.here = map.here;
    this.space = this.g.here.space;
    for (const n of map.nodes)
      this.squares.set(
        n.key,
        n.parts.map((at, i) => ({ epic: n.key, at, area: map.areas?.[n.places?.[i]?.[0] ?? -1] ?? '', feature: map.features?.[n.places?.[i]?.[1] ?? -1] ?? '', title: n.titles?.[i] ?? '' })),
      );
    this.mine = this.g.inOrder(this.g.all.filter((k) => this.node(k).space === this.space));
    this.foreign = [...this.g.path].filter((k) => this.node(k).space !== this.space);
    this.pen = document.createElement('canvas').getContext('2d');
    if (this.pen) this.pen.font = `600 12px ${font}`;
  }

  node(k: string): EpicNode {
    return this.g.node(k);
  }
  parts(k: string): readonly Square[] {
    return this.squares.get(k)!;
  }
  count(k: string, at: Stand): number {
    return this.parts(k).filter((p) => p.at === at).length;
  }
  sum(ks: readonly string[], f: (p: Square) => boolean = () => true): number {
    return total(ks.map((k) => this.parts(k).filter(f).length));
  }
  away(k: string): boolean {
    return this.node(k).space !== this.space;
  }
  areasOf(ks: readonly string[]): Set<string> {
    return new Set(ks.flatMap((k) => this.parts(k).map((p) => p.area)));
  }
  /** Some of the epics in `b` still wait on some of those in `a`. */
  waits(a: readonly string[], b: readonly string[]): boolean {
    return b.some((s) => a.some((t) => this.g.held(s, t)));
  }
  /** How wide the longest word of an epic's name is, so no word of it is ever cut. */
  wordy(k: string): number {
    const words = this.node(k).name.split(/\s+/);
    return Math.max(...words.map((w) => this.pen?.measureText(w).width ?? w.length * 7));
  }
}

/** One square for each part; one that is off this epic's way is faint. */
export const squaresOf = (p: Plan, parts: readonly Square[]): HTMLElement[] => parts.map((x) => el('i', p.g.path.has(x.epic) ? x.at : `${x.at} off`));

/** An epic as a ring that fills as its parts ship. */
export function ring(p: Plan, k: string): SVGElement {
  const big = k === p.here;
  const at = p.node(k).state;
  const [r, s] = big ? [10, 26] : [7, 18];
  const all = p.parts(k).length;
  const done = all ? p.count(k, 'shipped') / all : 0;
  const around = 2 * Math.PI * r;
  const marks = [shape('circle', { class: 'b', r })];
  if (at === 'shipped') marks.push(path('ck', 'M-3 .2-.9 2.3 3-2'));
  else if (done) marks.push(shape('circle', { class: 'p', r, 'stroke-dasharray': `${done * around} ${around}`, transform: 'rotate(-90)' }));
  if (at === 'working') marks.push(shape('circle', { class: 'd', r: big ? 4.5 : 3 }));
  return svg(`em-ring ${at}`, s, s, marks, `${-s / 2} ${-s / 2} ${s} ${s}`);
}
