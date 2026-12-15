/**
 * A drag on the Schedule steers real work (VAN-3166 point 8, VAN-5055).
 * Along a lane it writes the card's place, and its horizon when it lands
 * among another horizon's cards. Onto any other lane, an order or a
 * walk-in, it moves the goal to that lane's order. Onto a free slot, a
 * card or a line from the tray opens an order, when the program's limit
 * allows (VAN-3172 point 6); a part in the middle of an initiative opens
 * the start from the top instead (VAN-5063). A card at work stays where it is. Before the drop a note says what
 * the drop will change: when the card starts, and which cards move later.
 * A drag near the edge of the page scrolls it, so a line from the dock
 * reaches a slot out of view.
 */
import { inMiddle, minutesText, type ScheduleCard, type ScheduleData, type ScheduleLane, type ScheduleLine, type ScheduleProgram } from '@vantage/layout/core';
import { h } from '../dom.ts';
import type { Place } from './source.ts';

/** What a drop does, with the words that say so first. */
export type Drop =
  | { readonly kind: 'place'; readonly says: string; readonly key: string; readonly place: Place; readonly horizon?: string }
  | { readonly kind: 'goal'; readonly says: string; readonly key: string; readonly from?: string; readonly to: string; readonly place?: Place }
  | { readonly kind: 'handout'; readonly says: string; readonly orders: string; readonly title: string; readonly goals: readonly string[]; readonly from?: string }
  | { readonly kind: 'start'; readonly says: string; readonly key: string; readonly stream: string }
  | { readonly kind: 'refused'; readonly says: string };

/** How long a card takes from where it stands: what is left of the one at work, else its likely time. */
const takes = (c: ScheduleCard): number => (c.live ? Math.max(0, c.end - c.start) : c.time.likely);

/** Where each card of a lane starts once it runs in this order. */
function startsOf(cards: readonly ScheduleCard[]): Map<string, number> {
  const out = new Map<string, number>();
  let at = 0;
  for (const c of cards) {
    out.set(c.key, at);
    at += takes(c);
  }
  return out;
}

/** What dropping a card at `index` of `to` will do. */
export function dropCard(p: ScheduleProgram, key: string, to: ScheduleLane, index: number): Drop {
  const card = p.cards[key];
  if (!card) return { kind: 'refused', says: `${key} is not on this schedule.` };
  const from = p.lanes.find((l) => l.cards.includes(key));
  const others = to.cards.filter((k) => k !== key).map((k) => p.cards[k]!).filter(Boolean);
  // Nothing goes ahead of the card a builder works now.
  const at = Math.max(index, others[0]?.live ? 1 : 0);
  const next = [...others.slice(0, at), card, ...others.slice(at)];
  const before = others[at];
  const after = others[at - 1];
  const place: Place | undefined = before ? { before: before.key } : after ? { after: after.key } : undefined;
  const was = startsOf(from ? from.cards.map((k) => p.cards[k]!).filter(Boolean) : []);
  const now = startsOf(next);
  const starts = now.get(key)!;
  const said = [`It starts in ${minutesText(starts)}${was.has(key) || card.start ? `, not ${minutesText(was.get(key) ?? card.start)}` : ''}.`];
  const later = others.filter((c) => (now.get(c.key) ?? 0) > (to === from ? (was.get(c.key) ?? 0) : startsOf(others).get(c.key) ?? 0));
  if (later.length) said.push(`${later.map((c) => c.key).slice(0, 4).join(', ')}${later.length > 4 ? `, and ${later.length - 4} more,` : ''} ${later.length === 1 ? 'moves' : 'move'} ${minutesText(takes(card))} later.`);
  const live = others[0]?.live ? others[0] : undefined;
  const where = before ? `ahead of ${before.key}` : after ? `after ${after.key}` : 'first';
  const takesIt = at === 1 && live ? `, once ${live.key} ships` : '';
  if (from === to) {
    if (!place || (to.cards.indexOf(key) === at && to.cards.length === next.length)) return { kind: 'refused', says: `${key} stays where it is.` };
    const horizon = before?.horizon ?? after?.horizon;
    return { kind: 'place', key, place, ...(horizon && horizon !== card.horizon ? { horizon } : {}), says: `Dragging ${key} ${where}: the builder takes it ${at === 1 && live ? 'next' : 'in this place'}${takesIt}. ${said.join(' ')}${horizon && horizon !== card.horizon ? ` It moves to ${horizon}.` : ''}` };
  }
  if (card.live) return { kind: 'refused', says: `${key} is at work now; its builder finishes it where it is.` };
  const off = from?.key ? { from: from.key } : {};
  if (to.kind === 'free') {
    const room = opens(p, to);
    if ('kind' in room) return room;
    // A part in the middle starts only with every part before it (VAN-5063 point 2).
    if (card.stream && inMiddle(p, key)) return { kind: 'start', key, stream: card.stream, says: `${key} runs after other parts of its initiative. Drop to start from the top.` };
    return { kind: 'handout', orders: room.orders, title: `Build ${card.title}`, goals: [key], ...off, says: `Opening an order for ${key} (${card.title})${from?.key ? `, off ${from.key}` : ''}: a builder starts it when it picks the order up. Likely ${minutesText(card.time.likely)}.` };
  }
  if (!to.key) return { kind: 'refused', says: `This builder runs no order on file, so it takes no card. Drop ${key} on another lane, or on a free slot.` };
  return { kind: 'goal', key, ...off, to: to.key, ...(place ? { place } : {}), says: `Moving ${key} to ${to.key} (${to.title}), ${where}${takesIt}. ${said.join(' ')}` };
}

/** The kind a free slot opens an order in, or why it cannot open one now. */
function opens(p: ScheduleProgram, to: ScheduleLane): { readonly orders: string } | Extract<Drop, { kind: 'refused' }> {
  if (to.held) return { kind: 'refused', says: `The limit holds this slot. ${to.held}` };
  if (!p.orders) return { kind: 'refused', says: `${p.name} keeps no orders, so nothing can be handed out here.` };
  return { orders: p.orders };
}

/** What dropping a tray line on a slot will do: hand it out on a free slot the limit leaves open. */
export function dropLine(p: ScheduleProgram, line: ScheduleLine, to: ScheduleLane): Drop {
  if (to.kind !== 'free') return { kind: 'refused', says: 'A line from the tray goes onto a free slot.' };
  const room = opens(p, to);
  if ('kind' in room) return room;
  const goal = line.key ?? line.first?.key;
  if (!goal) return { kind: 'refused', says: 'This line has no item to hand out.' };
  const first = line.first ? `${line.first.key} (${line.first.title})` : goal;
  return { kind: 'handout', orders: room.orders, title: `Build ${line.title}`, goals: [goal], says: `Handing out ${line.key ?? 'the line'} (${line.title}): an order waits on it, and a builder starts ${first} when it picks the order up. Likely ${minutesText(line.likely)} for its ${line.open} open item${line.open === 1 ? '' : 's'}.` };
}

/** Pixels from a scroller's edge where a drag scrolls it. */
const EDGE = 56;
/** The most pixels a drag scrolls in one frame. */
const STEP = 18;

/** How far to scroll toward an edge the point is near: none in the middle, more the closer it gets. */
export function edgeStep(at: number, start: number, end: number): number {
  if (at < start + EDGE) return -Math.ceil(STEP * Math.min(1, (start + EDGE - at) / EDGE));
  if (at > end - EDGE) return Math.ceil(STEP * Math.min(1, (at - (end - EDGE)) / EDGE));
  return 0;
}

export interface DragHost {
  readonly data: ScheduleData;
  /** The page a drag scrolls when it nears its edge. */
  readonly scroller?: HTMLElement;
  /** Makes the drop; answers why when the hub refuses. */
  drop(d: Exclude<Drop, { kind: 'refused' }>): Promise<void>;
}

/** Steers the schedule drawn in `root` by pointer, for every program the reader may steer. */
export function installDrag(root: HTMLElement, host: DragHost): void {
  let drag: { key: string; line?: ScheduleLine; p: ScheduleProgram; el: HTMLElement; ghost?: HTMLElement; x0: number; y0: number; drop?: Drop | undefined } | undefined;
  const note = h('div', 'sc-note');
  note.hidden = true;
  const mark = h('i', 'sc-mark');
  const programOf = (el: Element): ScheduleProgram | undefined => {
    const lane = el.closest<HTMLElement>('[data-lane]')?.dataset['lane'];
    const prog = el.closest<HTMLElement>('[data-program]')?.dataset['program'];
    return host.data.programs.find((p) => (lane ? p.lanes.some((l) => l.id === lane) : p.id === prog));
  };
  root.addEventListener('pointerdown', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('.sc-card:not(.live),.sc-line-card');
    if (!el || e.button !== 0) return;
    const p = programOf(el);
    if (!p?.steer) return;
    const line = el.classList.contains('sc-line-card') ? p.tray.find((t) => (t.key ?? '') === (el.dataset['line'] ?? '')) : undefined;
    const key = el.dataset['key'] ?? line?.key ?? '';
    drag = { key, ...(line ? { line } : {}), p, el, x0: e.clientX, y0: e.clientY };
  });
  // While the pointer rests near the page's edge, the page scrolls a step a frame, and stops once it leaves.
  let at = { x: 0, y: 0 };
  let frame = 0;
  const roll = (): void => {
    frame = 0;
    const sc = host.scroller;
    if (!drag?.ghost || !sc) return;
    const box = sc.getBoundingClientRect();
    const inside = at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom;
    const dx = inside ? edgeStep(at.x, box.left, box.right) : 0;
    const dy = inside ? edgeStep(at.y, box.top, box.bottom) : 0;
    const before = { left: sc.scrollLeft, top: sc.scrollTop };
    if (dx || dy) sc.scrollBy(dx, dy);
    if (sc.scrollLeft === before.left && sc.scrollTop === before.top) return;
    hover(at.x, at.y);
    frame = requestAnimationFrame(roll);
  };
  const end = (): void => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    drag?.ghost?.remove();
    drag?.el.classList.remove('dragging');
    note.hidden = true;
    mark.remove();
    drag = undefined;
  };
  root.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.ghost) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
      drag.ghost = drag.el.cloneNode(true) as HTMLElement;
      drag.ghost.classList.add('sc-ghost');
      drag.el.classList.add('dragging');
      document.body.appendChild(drag.ghost);
      if (!note.isConnected) document.body.appendChild(note);
    }
    drag.ghost.style.left = `${e.clientX + 12}px`;
    drag.ghost.style.top = `${e.clientY + 12}px`;
    at = { x: e.clientX, y: e.clientY };
    hover(e.clientX, e.clientY);
    if (!frame) frame = requestAnimationFrame(roll);
  });
  /** What a drop at this point would do, said before the drop. */
  const hover = (px: number, py: number): void => {
    if (!drag) return;
    const e = { clientX: px, clientY: py };
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const track = under?.closest<HTMLElement>('.sc-track');
    root.querySelectorAll('.sc-free.drop-to').forEach((x) => x.classList.remove('drop-to'));
    const lane = track ? drag.p.lanes.find((l) => l.id === track.dataset['lane']) : undefined;
    if (!track || !lane) {
      drag.drop = undefined;
      note.hidden = true;
      mark.remove();
      return;
    }
    const cards = [...track.querySelectorAll<HTMLElement>('.sc-card')].filter((c) => c !== drag!.el);
    const index = cards.findIndex((c) => c.getBoundingClientRect().left + c.getBoundingClientRect().width / 2 > e.clientX);
    const slot = index < 0 ? cards.length : index;
    drag.drop = drag.line ? dropLine(drag.p, drag.line, lane) : dropCard(drag.p, drag.key, lane, slot);
    const box = track.getBoundingClientRect();
    const x = slot < cards.length ? cards[slot]!.getBoundingClientRect().left - box.left - 4 : (cards.at(-1)?.getBoundingClientRect().right ?? box.left) - box.left + 4;
    mark.style.left = `${Math.max(0, x)}px`;
    mark.classList.toggle('refused', drag.drop.kind === 'refused');
    if (!drag.line && lane.kind !== 'free') track.appendChild(mark);
    if (drag.drop.kind === 'handout' || drag.drop.kind === 'start') track.querySelector('.sc-free')?.classList.add('drop-to');
    note.textContent = drag.drop.says;
    note.classList.toggle('refused', drag.drop.kind === 'refused');
    note.style.left = `${Math.min(e.clientX + 16, innerWidth - 380)}px`;
    note.style.top = `${e.clientY + 64}px`;
    note.hidden = false;
  };
  root.addEventListener('pointerup', () => {
    const d = drag?.ghost ? drag.drop : undefined;
    end();
    if (d && d.kind !== 'refused') void host.drop(d);
  });
  root.addEventListener('pointercancel', end);
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag) end();
  });
}
