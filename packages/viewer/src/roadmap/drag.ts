/**
 * A drag on the Schedule steers real work (VAN-3166 point 8, VAN-5055).
 * Along a lane it writes the card's place, and its horizon when it lands
 * among another horizon's cards. Onto another order's lane it moves the
 * goal to that order. From the tray onto a free slot it hands the line
 * out, when the program's limit allows. Before the drop a note says what
 * the drop will change: when the card starts, and which cards move later.
 */
import { minutesText, type ScheduleCard, type ScheduleData, type ScheduleLane, type ScheduleLine, type ScheduleProgram } from '@vantage/layout/core';
import { h } from '../dom.ts';
import type { Place } from './source.ts';

/** What a drop does, with the words that say so first. */
export type Drop =
  | { readonly kind: 'place'; readonly says: string; readonly key: string; readonly place: Place; readonly horizon?: string }
  | { readonly kind: 'goal'; readonly says: string; readonly key: string; readonly from?: string; readonly to: string; readonly place?: Place }
  | { readonly kind: 'handout'; readonly says: string; readonly orders: string; readonly title: string; readonly goal: string }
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
  if (to.kind !== 'order' || !to.key) return { kind: 'refused', says: to.kind === 'free' ? 'A free slot takes a line from the tray, not a card.' : `A hand-out runs only what it was handed. Drop ${key} on an order's lane, or along its own lane.` };
  if (card.live) return { kind: 'refused', says: `${key} is at work now; its builder finishes it where it is.` };
  return { kind: 'goal', key, ...(from?.kind === 'order' && from.key ? { from: from.key } : {}), to: to.key, ...(place ? { place } : {}), says: `Moving ${key} to ${to.key} (${to.title}), ${where}${takesIt}. ${said.join(' ')}` };
}

/** What dropping a tray line on a slot will do: hand it out on a free slot the limit leaves open. */
export function dropLine(p: ScheduleProgram, line: ScheduleLine, to: ScheduleLane): Drop {
  if (to.kind !== 'free') return { kind: 'refused', says: 'A line from the tray goes onto a free slot.' };
  if (to.held) return { kind: 'refused', says: `The limit holds this slot. ${to.held}` };
  if (!p.orders) return { kind: 'refused', says: `${p.name} keeps no orders, so a line cannot be handed out here.` };
  const goal = line.key ?? line.first?.key;
  if (!goal) return { kind: 'refused', says: 'This line has no item to hand out.' };
  const first = line.first ? `${line.first.key} (${line.first.title})` : goal;
  return { kind: 'handout', orders: p.orders, title: `Build ${line.title}`, goal, says: `Handing out ${line.key ?? 'the line'} (${line.title}): an order waits on it, and a builder starts ${first} when it picks the order up. Likely ${minutesText(line.likely)} for its ${line.open} open item${line.open === 1 ? '' : 's'}.` };
}

export interface DragHost {
  readonly data: ScheduleData;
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
  const end = (): void => {
    drag?.ghost?.remove();
    drag?.el.classList.remove('dragging');
    note.hidden = true;
    mark.remove();
    drag = undefined;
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
    const at = index < 0 ? cards.length : index;
    drag.drop = drag.line ? dropLine(drag.p, drag.line, lane) : dropCard(drag.p, drag.key, lane, at);
    const box = track.getBoundingClientRect();
    const x = at < cards.length ? cards[at]!.getBoundingClientRect().left - box.left - 4 : (cards.at(-1)?.getBoundingClientRect().right ?? box.left) - box.left + 4;
    mark.style.left = `${Math.max(0, x)}px`;
    mark.classList.toggle('refused', drag.drop.kind === 'refused');
    if (!drag.line) track.appendChild(mark);
    else if (drag.drop.kind === 'handout') track.querySelector('.sc-free')?.classList.add('drop-to');
    note.textContent = drag.drop.says;
    note.classList.toggle('refused', drag.drop.kind === 'refused');
    note.style.left = `${Math.min(e.clientX + 16, innerWidth - 380)}px`;
    note.style.top = `${e.clientY + 64}px`;
    note.hidden = false;
  });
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
