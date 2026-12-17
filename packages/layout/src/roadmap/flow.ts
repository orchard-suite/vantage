/**
 * A roadmap as the flow of what waits on what: a lane per initiative, and
 * every item in a column after each item it waits on, so the chain of
 * waits reads left to right, across lanes too. No date places anything:
 * work with no forecast stands where its waits put it. The item that
 * frees the most work is marked as the next to move. The page and the
 * export both place from here, so the picture is the same wherever it
 * draws.
 */
import { RULES } from '../style.ts';
import { wrapText } from '../text/measure.ts';
import { fit, isOpen } from './common.ts';
import { hueOf, nameOf } from './outcomes.ts';
import type { Mark, RoadmapData, RoadmapItem, RoadmapLayout, SpanKind } from './types.ts';

const R = RULES.roadmap;
const F = R.flow;
const T = R.text;

/** One lane of the flow: an initiative and the work under it, or the work under no initiative. */
export interface FlowLane {
  readonly item?: RoadmapItem;
  readonly name: string;
  readonly hue: number;
  readonly done: number;
  readonly total: number;
  readonly cards: readonly FlowCard[];
  readonly rows: number;
}

export interface FlowCard {
  readonly item: RoadmapItem;
  readonly col: number;
  readonly row: number;
  /** It waits on open work. */
  readonly blocked: boolean;
  /** It has parts drawn here too. */
  readonly opens: boolean;
}

export interface FlowPlan {
  readonly lanes: readonly FlowLane[];
  readonly cols: number;
  /** The waits between drawn items: the work waited on, then the work that waits. */
  readonly waits: readonly { readonly from: string; readonly to: string }[];
  /** The open item that frees the most work, when one frees any. */
  readonly next?: string;
}

/** How a card reads: finished, under way, or not started. */
export const flowKind = (i: RoadmapItem): SpanKind => (i.class === 'done' ? 'done' : i.class === 'in-progress' ? 'building' : 'planned');

/** Where each item stands in the flow, and what moves next. */
export function flowPlan(data: RoadmapData): FlowPlan {
  const byKey = new Map(data.items.map((i) => [i.key, i]));
  const waitsOf = (i: RoadmapItem): string[] => i.waitsOn.filter((k) => byKey.has(k) && k !== i.key);
  // The column is one past the furthest work it waits on; a loop of waits stops where it began.
  const cols = new Map<string, number>();
  const colOf = (key: string, seen: Set<string>): number => {
    const known = cols.get(key);
    if (known !== undefined) return known;
    if (seen.has(key)) return 0;
    seen.add(key);
    const ws = waitsOf(byKey.get(key)!);
    const c = ws.length ? 1 + Math.max(...ws.map((w) => colOf(w, seen))) : 0;
    seen.delete(key);
    cols.set(key, c);
    return c;
  };
  for (const i of data.items) colOf(i.key, new Set());

  // Each item sits in the lane of its topmost drawn parent; a top item with nothing drawn under it is loose work.
  const rootOf = (i: RoadmapItem): RoadmapItem => {
    let at = i;
    const seen = new Set<string>();
    while (at.parent && byKey.has(at.parent) && !seen.has(at.key)) {
      seen.add(at.key);
      at = byKey.get(at.parent)!;
    }
    return at;
  };
  const parents = new Set(data.items.flatMap((i) => (i.parent && byKey.has(i.parent) ? [i.parent] : [])));
  const groups = new Map<string, RoadmapItem[]>();
  const loose: RoadmapItem[] = [];
  for (const i of data.items) {
    const root = rootOf(i);
    if (root.key === i.key) {
      if (!parents.has(i.key)) loose.push(i);
      continue;
    }
    groups.set(root.key, [...(groups.get(root.key) ?? []), i]);
  }
  // Finished work is counted in its lane's head, not drawn: nothing waits on it any more.
  // Rows fill column by column, each card near the work it waits on, so the lines cross less.
  const place = (items: readonly RoadmapItem[]): { cards: FlowCard[]; rows: number } => {
    const open = items.filter((i) => i.class !== 'done' && i.class !== 'parked');
    const rowOf = new Map<string, number>();
    const cards: FlowCard[] = [];
    let rows = 1;
    for (const col of [...new Set(open.map((i) => cols.get(i.key) ?? 0))].sort((a, b) => a - b)) {
      const near = (i: RoadmapItem): number => {
        const at = waitsOf(i).flatMap((k) => (rowOf.has(k) ? [rowOf.get(k)!] : []));
        return at.length ? at.reduce((a, b) => a + b, 0) / at.length : Infinity;
      };
      const here = open.filter((i) => (cols.get(i.key) ?? 0) === col).map((i, k) => ({ i, k, near: near(i) }));
      here.sort((a, b) => (a.near === b.near ? a.k - b.k : a.near - b.near));
      here.forEach(({ i }, row) => {
        rowOf.set(i.key, row);
        cards.push({ item: i, col, row, blocked: i.waitsOn.length > 0, opens: parents.has(i.key) });
      });
      rows = Math.max(rows, here.length);
    }
    return { cards, rows };
  };
  const tally = (items: readonly RoadmapItem[]): { done: number; total: number } => ({ done: items.filter((i) => i.class === 'done').length, total: items.length });
  const lanes: FlowLane[] = [...groups].map(([key, items]) => {
    const root = byKey.get(key)!;
    return { item: root, name: nameOf(root).text, hue: hueOf(root.key), ...tally(items), ...place(items) };
  });
  if (loose.length) lanes.push({ name: lanes.length ? 'Not under an outcome' : 'The work', hue: -1, ...tally(loose), ...place(loose) });

  // Columns no card stands in close up, keeping each card after the work it waits on.
  const dense = new Map([...new Set(lanes.flatMap((l) => l.cards.map((c) => c.col)))].sort((a, b) => a - b).map((c, k) => [c, k]));
  const packed = lanes.map((l) => ({ ...l, cards: l.cards.map((c) => ({ ...c, col: dense.get(c.col)! })) }));
  const drawn = new Set(packed.flatMap((l) => l.cards.map((c) => c.item.key)));
  const waits = data.items.filter((i) => drawn.has(i.key)).flatMap((i) => waitsOf(i).filter((k) => drawn.has(k)).map((k) => ({ from: k, to: i.key })));
  const next = nextToMove(data.items.filter((i) => drawn.has(i.key)), waits);
  return { lanes: packed, cols: Math.max(1, dense.size), waits, ...(next ? { next } : {}) };
}

/** The open work that waits on nothing and frees the most other work, under way first; none when nothing waits. */
function nextToMove(items: readonly RoadmapItem[], waits: FlowPlan['waits']): string | undefined {
  const freed = (key: string): number => {
    const seen = new Set<string>();
    const walk = (k: string): void => {
      for (const w of waits) if (w.from === k && !seen.has(w.to)) (seen.add(w.to), walk(w.to));
    };
    walk(key);
    return seen.size;
  };
  const ready = items.filter((i) => isOpen(i) && i.waitsOn.length === 0).map((i) => ({ i, n: freed(i.key) }));
  const best = ready.filter((r) => r.n > 0).sort((a, b) => b.n - a.n || Number(b.i.class === 'in-progress') - Number(a.i.class === 'in-progress'))[0];
  return best?.i.key;
}

export function layoutFlow(data: RoadmapData): RoadmapLayout {
  const plan = flowPlan(data);
  const marks: Mark[] = [];
  const boxes: RoadmapLayout['boxes'][number][] = [];
  const x0 = R.pad + F.head;
  const right = x0 + plan.cols * F.col;
  const at = new Map<string, { x: number; y: number }>();
  // A card holds its title's lines and its key under them; a row adds the room for the Next to move mark above it.
  const card = 2 * F.cardPad + F.titleLines * T.line + T.small;
  const row = card + F.mark;
  let y = R.pad;
  for (const lane of plan.lanes) {
    const h = Math.max(F.laneMin, lane.rows * row + 2 * F.lanePad);
    const room = F.head - R.timeline.stripe - R.gap * 2;
    const inset = R.pad + R.timeline.stripe;
    const factsY = y + F.lanePad + T.head + R.gap * 2 + T.small;
    marks.push({
      t: 'outcome',
      ...(lane.item ? { key: lane.item.key, ...(lane.item.url ? { url: lane.item.url } : {}) } : {}),
      hue: lane.hue,
      x: R.pad,
      y,
      w: right - R.pad,
      h,
      name: { x: inset, y: y + F.lanePad + T.head + R.gap, text: fit(lane.name, T.head, 'semibold', room) },
      facts: { x: inset, y: factsY, text: fit(`${lane.done} of ${lane.total} done${lane.item ? `, ${lane.item.stateText}` : ''}`, T.small, 'regular', room) },
      ...(lane.total ? { meter: { x: inset, y: factsY + R.gap, w: room, h: R.timeline.meter, share: lane.done / lane.total } } : {}),
    });
    if (lane.item) boxes.push({ id: lane.item.key, name: `${lane.item.key} ${lane.item.title}`, x: R.pad, y, w: F.head, h });
    for (const c of lane.cards) {
      const cx = x0 + c.col * F.col;
      const cy = y + F.lanePad + c.row * row + F.mark;
      const inner = F.card - 2 * F.cardPad;
      const title = wrapText(c.item.title, T.body, c.opens ? 'semibold' : 'medium', inner, F.titleLines);
      const first = cy + F.cardPad + T.body;
      const keyY = cy + F.cardPad + F.titleLines * T.line + T.small;
      const blockRoom = c.blocked ? R.outcomes.blockRoom : 0;
      marks.push({
        t: 'card',
        key: c.item.key,
        ...(c.item.url ? { url: c.item.url } : {}),
        hue: lane.hue,
        kind: flowKind(c.item),
        blocked: c.blocked,
        opens: c.opens,
        lines: title.lines.map((text, k) => ({ x: cx + F.cardPad, y: first + k * T.line, text })),
        id: { x: cx + F.cardPad + blockRoom, y: keyY, text: c.blocked ? `${c.item.key} · waits` : c.item.key },
        x: cx,
        y: cy,
        w: F.card,
        h: card,
      });
      if (c.item.key === plan.next) marks.push({ t: 'note', label: { x: cx + R.nudge, y: cy - R.nudge, text: 'Next to move' }, tone: 'in-progress' });
      boxes.push({ id: c.item.key, name: `${c.item.key} ${c.item.title}`, x: cx, y: cy, w: F.card, h: card });
      at.set(c.item.key, { x: cx, y: cy + card / 2 });
    }
    y += h + F.laneGap;
  }
  for (const w of plan.waits) {
    const a = at.get(w.from)!;
    const b = at.get(w.to)!;
    marks.push({ t: 'wait', from: w.from, to: w.to, x1: a.x + F.card, y1: a.y, x2: b.x, y2: b.y, late: false });
  }
  if (!plan.lanes.length) {
    marks.push({ t: 'note', label: { x: R.pad, y: y + T.line, text: 'Nothing here yet.' }, tone: 'muted' });
    y += T.line * 2;
  }
  return { look: 'flow', width: right + R.pad, height: y - F.laneGap + R.pad, marks, boxes };
}
