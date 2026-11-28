/**
 * The path look: the open items laid out by what they wait on, left to
 * right, a column per step of the longest chain that reaches each. With a
 * milestone, only the items that reach it stand, it ends the picture, its
 * critical chain is drawn bright, and every other item says its slack.
 */
import { RULES } from '../style.ts';
import { textWidth } from '../text/measure.ts';
import { finishWords, fit, isOpen, shortDay, toneOf } from './common.ts';
import type { CardLine, Mark, RoadmapData, RoadmapItem, RoadmapLayout } from './types.ts';
import type { Rect } from '../geometry.ts';

const R = RULES.roadmap;
const P = R.path;
const T = R.text;

/** The open items that reach the milestone: those toward it, and everything they wait on, all the way back. */
function reaching(data: RoadmapData, open: ReadonlyMap<string, RoadmapItem>): Set<string> {
  const m = data.milestone;
  if (!m) return new Set(open.keys());
  const seen = new Set<string>();
  const stack = [...m.toward, ...m.path, ...Object.keys(m.slack)].filter((k) => open.has(k));
  while (stack.length) {
    const k = stack.pop()!;
    if (seen.has(k)) continue;
    seen.add(k);
    for (const w of open.get(k)?.waitsOn ?? []) if (open.has(w)) stack.push(w);
  }
  return seen;
}

/** Each item's column: one past the deepest open item it waits on. A loop is cut where it closes. */
function depths(keys: readonly string[], open: ReadonlyMap<string, RoadmapItem>): Map<string, number> {
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const of = (k: string): number => {
    const known = depth.get(k);
    if (known !== undefined) return known;
    if (visiting.has(k)) return 0;
    visiting.add(k);
    const d = Math.max(-1, ...(open.get(k)?.waitsOn ?? []).filter((w) => keys.includes(w)).map(of)) + 1;
    visiting.delete(k);
    depth.set(k, d);
    return d;
  };
  for (const k of keys) of(k);
  return depth;
}

/** The path's order: the chain's items with each one's step, and the open items no arrow touches. */
export interface PathOrder {
  readonly open: ReadonlyMap<string, RoadmapItem>;
  /** Everything drawn, chain and loose, in the kind's order. */
  readonly all: readonly string[];
  readonly keys: readonly string[];
  readonly depth: ReadonlyMap<string, number>;
  readonly loose: readonly string[];
}

export function pathOrder(data: RoadmapData): PathOrder {
  const open = new Map(data.items.filter(isOpen).map((i) => [i.key, i]));
  const keep = reaching(data, open);
  const all = data.items.filter((i) => keep.has(i.key)).map((i) => i.key);
  // The chain is every item an arrow touches; with a milestone, everything that reaches it. The rest stand loose under it.
  const touched = new Set(all.flatMap((k) => { const w = open.get(k)!.waitsOn.filter((x) => keep.has(x)); return w.length ? [k, ...w] : []; }));
  const keys = data.milestone ? all : all.filter((k) => touched.has(k));
  return { open, all, keys, depth: depths(keys, open), loose: all.filter((k) => !keys.includes(k)) };
}

export function layoutPath(data: RoadmapData): RoadmapLayout {
  const { open, all, keys, loose, depth } = pathOrder(data);
  const keep = new Set(all);
  const cols = keys.length ? Math.max(0, ...depth.values()) + 1 : 0;
  const linked = keys.length > 0;
  const marks: Mark[] = [];
  const boxes: RoadmapLayout['boxes'][number][] = [];
  const at = new Map<string, Rect>();
  const m = data.milestone;
  const critical = new Set(m?.path ?? []);
  const top = R.pad + (linked ? 0 : P.hint);
  if (!linked) marks.push({ t: 'note', label: { x: R.pad, y: R.pad + T.body, text: all.length ? 'No open item says what it waits on yet; link items with waits-on and the path draws them in order.' : 'No open item to draw.' }, tone: 'muted' });
  let bottom = top;
  // Each column sits in the order of what it waits on, so a chain runs level and arrows cross least.
  const row = new Map<string, number>();
  for (let c = 0; c < cols; c++) {
    const here = keys.filter((k) => depth.get(k) === c);
    const pull = (k: string): number => {
      const rows = open.get(k)!.waitsOn.map((w) => row.get(w)).filter((r): r is number => r !== undefined);
      return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : here.indexOf(k);
    };
    here.sort((a, b) => pull(a) - pull(b) || keys.indexOf(a) - keys.indexOf(b)).forEach((k, n) => row.set(k, n));
    let y = top;
    for (const k of here) {
      const i = open.get(k)!;
      const r = { x: R.pad + c * (P.width + P.colGap), y, w: P.width, h: P.height };
      marks.push(node(i, r, data, critical.has(k), m?.slack[k]));
      boxes.push({ id: k, name: `${k} ${i.title}`, ...r });
      at.set(k, r);
      y += P.height + P.rowGap;
    }
    bottom = Math.max(bottom, y);
  }
  for (const k of keys) {
    const to = at.get(k)!;
    for (const w of open.get(k)!.waitsOn) {
      const from = at.get(w);
      if (from) marks.push({ t: 'edge', d: curve(from, to, top), critical: critical.has(w) && critical.has(k) });
    }
  }
  if (loose.length) {
    // Items no arrow touches sit in a grid under the chain, so the chain reads as a chain.
    let y = bottom + (linked ? P.hint : 0);
    if (linked) marks.push({ t: 'note', label: { x: R.pad, y: y - P.rowGap, text: `${loose.length} more wait on nothing, and nothing waits on them` }, tone: 'muted' });
    loose.forEach((k, n) => {
      const i = open.get(k)!;
      const r = { x: R.pad + (n % P.grid) * (P.width + P.rowGap), y: y + Math.floor(n / P.grid) * (P.height + P.rowGap), w: P.width, h: P.height };
      marks.push(node(i, r, data, false, m?.slack[k]));
      boxes.push({ id: k, name: `${k} ${i.title}`, ...r });
    });
    y += Math.ceil(loose.length / P.grid) * (P.height + P.rowGap);
    bottom = y;
  }
  const gridWidth = loose.length ? R.pad * 2 + Math.min(loose.length, P.grid) * (P.width + P.rowGap) - P.rowGap : 0;
  let width = Math.max(gridWidth, R.pad * 2 + cols * P.width + Math.max(0, cols - 1) * P.colGap);
  if (m) {
    const mx = R.pad + cols * (P.width + P.colGap) + P.milestone;
    // The milestone's arrows come from the items that work toward it; with none named, from every item nothing waits on.
    const direct = keys.filter((k) => m.toward.includes(k));
    const ends = direct.length ? direct : keys.filter((k) => !keys.some((o) => open.get(o)!.waitsOn.includes(k)));
    const mid = ends.length ? ends.map((k) => at.get(k)!).reduce((s, r) => s + r.y + r.h / 2, 0) / ends.length : top + P.height / 2;
    for (const k of ends) {
      const r = at.get(k)!;
      marks.push({ t: 'edge', d: curve(r, { x: mx - P.milestone, y: mid - P.height / 2, w: 0, h: P.height }, top), critical: critical.has(k) });
    }
    const when = m.date ? `${shortDay(m.date)}${m.atRisk && m.p85 ? `, 85% ${shortDay(m.p85)}` : ''}` : m.p85 ? `85% by ${shortDay(m.p85)}` : 'no date';
    const words = fit(`${m.title}: ${when}`, T.small, 'semibold', P.width + P.colGap);
    marks.push({ t: 'milestone', x: mx, y: mid, size: P.milestone, atRisk: m.atRisk, label: { x: mx - P.milestone, y: mid + P.milestone + T.body + R.nudge, text: words } });
    width = mx - P.milestone + textWidth(words, T.small, 'semibold') + R.pad;
    bottom = Math.max(bottom, mid + P.milestone + T.body * 2 + R.gap);
  }
  return { look: 'path', width: Math.max(width, R.pad * 2 + P.width), height: bottom + R.pad, marks, boxes };
}

function node(i: RoadmapItem, r: Rect, data: RoadmapData, critical: boolean, slack: number | undefined): Mark {
  const x = r.x + R.lanes.inset;
  const inner = r.w - 2 * R.lanes.inset;
  const tone = toneOf(i, data);
  const sub = critical ? 'on the critical path' : slack !== undefined ? `slack ${slack}d` : finishWords(i);
  const lines: CardLine[] = [
    { role: 'key', x, y: r.y + R.lanes.inset + T.small, text: i.key },
    { role: 'state', x: x + inner, y: r.y + R.lanes.inset + T.small, text: fit(i.stateText, T.small, 'semibold', inner / 2), anchor: 'end', tone: i.class },
    { role: 'title', x, y: r.y + R.lanes.inset + T.small + T.line + 2, text: fit(i.title, T.title, 'semibold', inner) },
    { role: critical || tone === 'late' ? 'warn' : 'meta', x, y: r.y + r.h - R.lanes.inset, text: fit(sub, T.small, 'regular', inner), tone: critical ? 'late' : tone },
  ];
  return { t: 'card', key: i.key, tone: critical ? 'late' : tone, dim: false, open: false, ...(i.url ? { url: i.url } : {}), lines, ...r };
}

/**
 * An arrow from one item to the next column's: one curve. One that skips a
 * column rides the gap above the rows it passes, so it never runs behind
 * a card: up into the gap, along it, and down into its end.
 */
function curve(from: Rect, to: Rect, top: number): [number, number][] {
  const fx = from.x + from.w;
  const fy = from.y + from.h / 2;
  const tx = to.x;
  const ty = to.y + to.h / 2;
  if (tx - fx <= P.colGap) {
    const mx = (fx + tx) / 2;
    return [[fx, fy], [mx, fy], [mx, ty], [tx, ty]];
  }
  const lane = Math.min(from.y, to.y) - P.rowGap / 2;
  const ride = Math.max(lane, top - P.rowGap / 2);
  const a = fx + P.colGap / 2;
  const b = tx - P.colGap / 2;
  return [[fx, fy], [a, fy], [fx, ride], [a, ride], [(a + b) / 2, ride], [(a + b) / 2, ride], [b, ride], [tx, ride], [b, ty], [tx, ty]];
}
