/**
 * The lanes look: one column per lane in the kind's order, the open items
 * as cards in their place, and what is done or parked folded into a shelf
 * the reader opens. A card opened in place lists its parts. An arrow runs
 * from each item to the item that waits on it.
 */
import { RULES } from '../style.ts';
import { textWidth } from '../text/measure.ts';
import { finishWords, fit, isOpen, proofWords, toneOf } from './common.ts';
import type { CardLine, Mark, RoadmapData, RoadmapItem, RoadmapLayout, RoadmapOptions } from './types.ts';
import type { Rect } from '../geometry.ts';

const L = RULES.roadmap.lanes;
const T = RULES.roadmap.text;
const PAD = RULES.roadmap.pad;

/** How many of a shelf's items it names before it counts the rest. */
const SHELF_NAMES = 3;

function partsHeight(i: RoadmapItem): number {
  const n = Math.min(i.partList?.length ?? 0, L.partsMax);
  return n ? L.partsHead + n * L.partRow + ((i.partList?.length ?? 0) > L.partsMax ? L.partRow : 0) : 0;
}

/** A card's lines and its parts meter, placed in its rectangle. */
function card(i: RoadmapItem, r: Rect, data: RoadmapData, open: boolean, dim: boolean): Mark {
  const x = r.x + L.inset;
  const right = r.x + r.w - L.inset;
  const inner = r.w - 2 * L.inset;
  const tone = toneOf(i, data);
  const state = fit(i.stateText, T.small, 'semibold', inner / 2);
  // Lines step down the card from the top; the meta line sits on its floor.
  const at = (n: number): number => r.y + L.inset + T.small + n * T.line + (n ? 2 : 0);
  const lines: CardLine[] = [
    { role: 'key', x, y: at(0), text: i.key },
    { role: 'state', x: right, y: at(0), text: state, anchor: 'end', tone: i.class },
    { role: 'title', x, y: at(1), text: fit(i.title, T.title, 'semibold', inner) },
  ];
  if (i.note) lines.push({ role: 'note', x, y: at(2), text: fit(i.note, T.small, 'regular', inner) });
  const metaY = r.y + L.card - L.inset;
  const proof = proofWords(i, data);
  lines.push({ role: tone === 'quiet' || tone === 'asking' ? 'warn' : 'meta', x, y: metaY, text: fit(i.run ? `working: ${i.run}` : proof, T.small, 'regular', inner / 2), tone });
  lines.push({ role: tone === 'late' ? 'warn' : 'forecast', x: right, y: metaY, text: finishWords(i), anchor: 'end', tone });
  let meter: (Rect & { share: number }) | undefined;
  if (i.parts.total) {
    const base = at(3) + 2;
    meter = { x, y: base - L.barHeight, w: L.bar, h: L.barHeight, share: i.parts.done / i.parts.total };
    lines.push({ role: 'meta', x: x + L.bar + L.inset / 2, y: base + 1, text: `${i.parts.done} of ${i.parts.total} parts` });
  }
  if (open && i.partList?.length) {
    let y = r.y + L.card + L.partsHead - L.inset / 2;
    lines.push({ role: 'parts-head', x, y, text: 'PARTS' });
    const keyW = Math.max(...i.partList.slice(0, L.partsMax).map((p) => textWidth(p.key, T.small, 'regular'))) + L.inset / 2;
    for (const p of i.partList.slice(0, L.partsMax)) {
      y += L.partRow;
      lines.push({ role: 'part-key', x: x + L.inset, y, text: p.key, tone: p.class });
      lines.push({ role: 'part', x: x + L.inset + keyW, y, text: fit(p.title, T.body, 'regular', inner - L.inset - keyW), tone: p.class });
    }
    if (i.partList.length > L.partsMax) lines.push({ role: 'meta', x: x + L.inset, y: y + L.partRow, text: `${i.partList.length - L.partsMax} more on the item page` });
  }
  return { t: 'card', key: i.key, tone, dim, open, ...(i.url ? { url: i.url } : {}), lines, ...(meter ? { meter } : {}), ...r };
}

/** The words on a shelf: how many are done and parked, and the first few by title. */
function shelfText(items: readonly RoadmapItem[], width: number): string {
  const done = items.filter((i) => i.class === 'done').length;
  const parked = items.length - done;
  const counts = [done ? `${done} done` : '', parked ? `${parked} parked` : ''].filter(Boolean).join(', ');
  const names = items.slice(0, SHELF_NAMES).map((i) => i.title).join(', ');
  return fit(`${counts}: ${names}${items.length > SHELF_NAMES ? ', …' : ''}`, T.small, 'regular', width);
}

export function layoutLanes(data: RoadmapData, opts: RoadmapOptions): RoadmapLayout {
  const open = opts.open ?? new Set<string>();
  const marks: Mark[] = [];
  const boxes: RoadmapLayout['boxes'][number][] = [];
  const at = new Map<string, Rect>();
  const lanes = [...data.lanes];
  if (data.items.some((i) => !lanes.some((l) => l.id === i.lane))) lanes.push({ id: '', text: 'No lane' });
  let bottom = 0;
  lanes.forEach((lane, n) => {
    const x = PAD + n * (L.width + L.gap);
    const items = data.items.filter((i) => (lanes.some((l) => l.id === i.lane) ? i.lane === lane.id : lane.id === ''));
    const live = items.filter(isOpen);
    const closed = items.filter((i) => !isOpen(i));
    const shelfId = `shelf:${lane.id}`;
    const shown = open.has(shelfId) ? [...live, ...closed] : live;
    let y = PAD + L.head;
    const lanesMark: Mark[] = [];
    for (const i of shown) {
      const isOpenCard = open.has(i.key);
      const h = L.card + (isOpenCard ? partsHeight(i) : 0);
      const r = { x, y, w: L.width, h };
      lanesMark.push(card(i, r, data, isOpenCard, !isOpen(i)));
      boxes.push({ id: i.key, name: `${i.key} ${i.title}`, ...r });
      at.set(i.key, r);
      y += h + L.cardGap;
    }
    if (closed.length) {
      const r = { x, y, w: L.width, h: L.shelf };
      const text = open.has(shelfId) ? `Fold ${closed.length} done and parked` : shelfText(closed, L.width - 2 * L.inset);
      lanesMark.push({ t: 'shelf', id: shelfId, label: { x: x + L.inset, y: y + L.shelf / 2 + T.small / 2 - 1, text }, ...r });
      boxes.push({ id: shelfId, name: text, ...r });
      y += L.shelf + L.cardGap;
    }
    bottom = Math.max(bottom, y);
    marks.push({ t: 'lane', x: x - L.cardGap / 2, y: PAD, w: L.width + L.cardGap, h: 0, title: { x, y: PAD + T.head + RULES.roadmap.nudge, text: lane.text }, count: { x: x + L.width, y: PAD + T.head + RULES.roadmap.nudge, text: `${live.length} open`, anchor: 'end' } });
    marks.push(...lanesMark);
  });
  const height = bottom + PAD;
  // Every lane runs the full height, so the columns read as one board.
  for (let k = 0; k < marks.length; k++) {
    const m = marks[k]!;
    if (m.t === 'lane') marks[k] = { ...m, h: height - 2 * PAD + L.cardGap };
  }
  for (const i of data.items) {
    const to = at.get(i.key);
    if (!to) continue;
    for (const w of i.waitsOn) {
      const from = at.get(w);
      if (from) marks.push({ t: 'edge', d: route(from, to), critical: data.milestone?.path.includes(w) === true && data.milestone.path.includes(i.key) });
    }
  }
  return { look: 'lanes', width: PAD * 2 + lanes.length * L.width + (lanes.length - 1) * L.gap, height, marks, boxes };
}

/** A curve from the item waited on to the one that waits: across lanes side to side, within a lane round its right edge. */
function route(from: Rect, to: Rect): [number, number][] {
  const fy = from.y + L.card / 2;
  const ty = to.y + L.card / 2;
  if (from.x === to.x) {
    const x = from.x + from.w;
    return [[x, fy], [x + L.edgeBow, fy], [x + L.edgeBow, ty], [x, ty]];
  }
  const ltr = from.x < to.x;
  const fx = ltr ? from.x + from.w : from.x;
  const tx = ltr ? to.x : to.x + to.w;
  const mx = (fx + tx) / 2;
  return [[fx, fy], [mx, fy], [mx, ty], [tx, ty]];
}
