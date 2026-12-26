/**
 * The Schedule look (VAN-3166): a program's builders as lanes, each card
 * placed from now by its likely time in the program's lineup, with
 * each lane's likely and late end; left of now a strip of what each lane
 * shipped today, and what finished builders shipped on its program's row,
 * in a column that stays a thin strip of counts until the reader opens it
 * to chips; a free slot for the room the limit leaves, one short row; the
 * tray of lines no builder carries, docked beside the schedule so a slot
 * and a line are on screen together; and a program with no builder folded
 * to one row. A click on a free slot picks a line to hand out, and a
 * line's Hand out sends it to the next free slot. On a phone each lane
 * stacks as its card at work and the next two, then the tray. The names
 * stay pinned left and the hours on top; text keeps its size and the page
 * pans in time.
 */
import { HOUR, laneScale, minutesText, runLane, scheduleSpan, type LaneRun, type ScheduleData, type ScheduleLane, type ScheduleLine, type ScheduleProgram, type ScheduleShipped } from '@vantage/layout/core';
import { drawRunLane } from '../run-lane.ts';
import { h } from '../dom.ts';
import { dropLine, type Drop } from './drag.ts';
import { laneHead, scheduleCard, type CardHost } from './schedule-card.ts';

/** Pixels to a minute of agent time on a laptop. */
export const PER_MINUTE = 4;
/** The narrowest a card is drawn, so its words never shrink. */
export const CARD_MIN = 220;
const GAP = 8;
/** The open shipped column's lane of today's runs, inside its padding. */
export const SHIP_LANE = 172;
/** The tray lines a phone shows before it counts the rest. */
const PHONE_LINES = 4;
/** The cards a phone shows of each lane: the one at work and the next two. */
const PHONE_CARDS = 3;

export interface ScheduleHost extends CardHost {
  readonly data: ScheduleData;
  /** Only this program, when the filter names one. */
  readonly program?: string;
  /** Only cards and lines the reader's find matches. */
  readonly words?: Find;
  readonly phone: boolean;
  /** The shipped column opened to chips; else a thin strip of counts. */
  readonly shippedOpen?: boolean;
  /** Opens or closes the shipped column. */
  readonly toggleShipped?: () => void;
  /** Hands a line out; none when the reader may not steer. */
  readonly hand?: (d: HandOut) => void;
}

/** A drop that hands a line out. */
export type HandOut = Extract<Drop, { kind: 'handout' }>;

/** What the reader's find narrows to: words a key or a title holds, or the keys a query names, as the hub answered it. */
export type Find = string | ReadonlySet<string>;

/** Whether a card or a line matches the reader's find. */
export const matches = (find: Find | undefined, ...texts: readonly (string | undefined)[]): boolean =>
  !find || (typeof find === 'string' ? texts.some((t) => t?.toLowerCase().includes(find.toLowerCase())) : texts.some((t) => t !== undefined && find.has(t)));

export function renderSchedule(host: ScheduleHost): HTMLElement {
  const shown = host.data.programs.filter((p) => !host.program || p.id === host.program);
  const open = shown.filter((p) => !p.folded || (host.program !== undefined && p.lanes.length));
  const folded = shown.filter((p) => !open.includes(p));
  if (!shown.length) return h('p', 'rm-none', 'No program here has open work.');
  return host.phone ? phone(host, open, folded) : desk(host, open, folded);
}


function desk(host: ScheduleHost, open: readonly ScheduleProgram[], folded: readonly ScheduleProgram[]): HTMLElement {
  const span = scheduleSpan(open);
  const width = span * PER_MINUTE + CARD_MIN;
  const grid = h('div', 'sc-grid');
  grid.style.setProperty('--sc-w', `${width}px`);
  // The hours on top, pinned while the page scrolls down.
  const axis = h('div', 'sc-axis');
  for (let m = 0; m <= span; m += HOUR) {
    const t = h('span', 'sc-tick', m ? `+${m / HOUR} h` : 'now');
    t.style.left = `${m * PER_MINUTE}px`;
    axis.appendChild(t);
  }
  const wide = host.shippedOpen === true;
  if (wide) grid.classList.add('ship-open');
  const total = open.reduce((n, p) => n + p.shipped.length + p.lanes.reduce((m, l) => m + l.done.length, 0), 0);
  const shipHead = h('button', 'sc-c sc-shiphead', wide ? 'Shipped today ‹' : `✓ ${total}`);
  shipHead.type = 'button';
  shipHead.title = wide ? 'Close the shipped column' : `${total} shipped today. Open the column.`;
  shipHead.setAttribute('aria-expanded', String(wide));
  const toggle = host.toggleShipped;
  if (toggle) shipHead.addEventListener('click', () => toggle());
  grid.append(h('div', 'sc-c sc-ah', 'Builders · scroll for later'), shipHead, axis);
  // Every row's runs share one scale, from the first run today to now, so a run reads the same on each.
  const runs = open.flatMap((p) => [...(p.today ?? []), ...p.lanes.flatMap((l) => l.today ?? [])]);
  const from = runs.reduce((a, r) => (r.start < a ? r.start : a), host.data.now);
  const day = wide && runs.length ? { x: laneScale(from, host.data.now, SHIP_LANE) } : undefined;
  for (const p of open) {
    grid.append(programHead(p), shippedCell('sc-pd', p.shipped, wide, p.today, day), h('div', 'sc-c sc-pt'));
    for (const l of p.lanes) {
      const free = l.kind === 'free' ? ' free' : '';
      const head = h('div', `sc-c sc-head${free}`);
      head.appendChild(laneHead(l, p));
      grid.append(head, shippedCell('sc-done', l.done, wide, l.today, day), laneTrack(host, p, l));
    }
  }
  const wrap = h('div', 'sc-wrap');
  wrap.appendChild(grid);
  if (folded.length) wrap.appendChild(foldedRows(folded));
  return wrap;
}

function programHead(p: ScheduleProgram): HTMLElement {
  const el = h('div', 'sc-c sc-ph');
  el.appendChild(h('b', 'sc-pname', p.name));
  const at = p.lanes.filter((l) => l.builder?.live || l.starting).length;
  el.appendChild(h('span', 'sc-sum', `${p.open} open · ${at} builder${at === 1 ? '' : 's'} at work`));
  if (p.cap !== undefined) {
    const limit = h('span', 'sc-limit', p.why ? `Limit ${p.cap}: ${p.why}` : `Runs ${p.cap} builder${p.cap === 1 ? '' : 's'} at once`);
    if (p.until) limit.append(document.createTextNode(/[.!?]$/.test(limit.textContent ?? '') ? ' ' : '. '), untilWords(p.until));
    el.appendChild(limit);
  }
  if (p.walkins !== undefined) {
    const walking = p.lanes.filter((l) => l.kind === 'walk-in' && (l.builder?.live || l.starting)).length;
    el.appendChild(h('span', 'sc-limit', `Walk-ins: ${walking} of ${p.walkins}, outside the limit`));
  }
  return el;
}

/** What a row shipped today: its count in the thin strip; open, its runs today on the one lane of runs, then a chip for each item, its title and release on hover. */
function shippedCell(cls: string, done: readonly ScheduleShipped[], wide: boolean, runs: readonly LaneRun[] = [], day?: { readonly x: (at: string) => number }): HTMLElement {
  const el = h('div', `sc-c ${cls}`);
  if (day && runs.length) el.appendChild(drawRunLane(runLane(runs, day.x), { width: SHIP_LANE, cls: 'sc-runs' }));
  if (!done.length) return el;
  const says = (d: ScheduleShipped): string => `${d.key} ${d.title} · Shipped${d.release ? ` · ${d.release}` : ''}`;
  if (!wide) {
    const n = h('span', 'sc-count', `✓ ${done.length}`);
    n.title = done.map(says).join('\n');
    el.appendChild(n);
    return el;
  }
  for (const d of done) {
    const chip = h(d.url ? 'a' : 'span', 'sc-chip', d.key);
    if (d.url && chip instanceof HTMLAnchorElement) chip.href = d.url;
    chip.title = says(d);
    el.appendChild(chip);
  }
  return el;
}

/** A lane's cards from now, each at its likely start, never narrower than its words; the likely and late ends after them. */
function laneTrack(host: ScheduleHost, p: ScheduleProgram, l: ScheduleLane): HTMLElement {
  const el = h('div', `sc-c sc-track${l.kind === 'free' ? ' free' : ''}`);
  el.dataset['lane'] = l.id;
  el.appendChild(h('i', 'sc-now'));
  if (l.kind === 'free') el.appendChild(freeSlot(host, p, l));
  let right = 0;
  for (const k of l.cards) {
    const c = p.cards[k];
    if (!c || !matches(host.words, c.key, c.title)) continue;
    const card = scheduleCard(c, host, { lane: l });
    const x = Math.max(c.start * PER_MINUTE, right ? right + GAP : 0);
    const w = Math.max(CARD_MIN, (c.end - c.start) * PER_MINUTE - GAP);
    card.style.left = `${x}px`;
    card.style.width = `${w}px`;
    right = x + w;
    el.appendChild(card);
  }
  if (l.cards.length) {
    const likely = Math.max(l.likely * PER_MINUTE, right + GAP);
    const late = Math.max(l.late * PER_MINUTE, likely + GAP);
    const band = h('div', 'sc-late');
    band.style.left = `${likely}px`;
    band.style.width = `${late - likely}px`;
    band.append(h('span', 'sc-end', `Likely end, +${minutesText(l.likely)}`), h('span', 'sc-end late', `Late end, +${minutesText(l.late)}`));
    el.appendChild(band);
  }
  return el;
}

/** A tray's lines the reader's words leave. */
const linesOf = (host: ScheduleHost, p: ScheduleProgram): ScheduleLine[] => p.tray.filter((t) => matches(host.words, t.key, t.title, t.first?.key, t.first?.title));

/** The program's first free slot the limit leaves open. */
const openSlot = (p: ScheduleProgram): ScheduleLane | undefined => p.lanes.find((l) => l.kind === 'free' && !l.held);

/** A line's order onto a slot, when the reader may make it. */
function handOutOf(host: ScheduleHost, p: ScheduleProgram, t: ScheduleLine, slot: ScheduleLane | undefined): HandOut | undefined {
  if (!host.hand || !p.steer || !slot) return undefined;
  const d = dropLine(p, t, slot);
  return d.kind === 'handout' ? d : undefined;
}

/** What ends a program's limit, as words with its link: it lifts by itself when that ends (VAN-3173). */
function untilWords(u: NonNullable<ScheduleProgram['until']>): HTMLElement {
  const el = h('span', 'sc-until', 'It lifts when ');
  const a = h('a', undefined, `${u.key} (${u.title})`);
  if (a instanceof HTMLAnchorElement) a.href = u.url;
  el.append(a, document.createTextNode(' ends.'));
  return el;
}

/** A free slot: one short row; a click on it picks a line from the tray to hand out. */
function freeSlot(host: ScheduleHost, p: ScheduleProgram, l: ScheduleLane): HTMLElement {
  const hand = host.hand;
  const tray = linesOf(host, p);
  const lines = tray.filter((t) => handOutOf(host, p, t, l));
  if (l.held || !hand || !lines.length) {
    const slot = h('div', `sc-free${l.held ? ' held' : ''}`, l.held ? `Free. ${l.held} ` : hand && p.steer ? `Free. ${tray[0] ? dropLine(p, tray[0], l).says : 'Nothing ready to start fits here.'}` : 'Free.');
    if (l.held) slot.append(p.until ? untilWords(p.until) : 'Nothing new starts here until it lifts.');
    slot.dataset['free'] = l.id;
    return slot;
  }
  const el = h('div', 'sc-free open');
  el.dataset['free'] = l.id;
  const pick = h('button', 'sc-free-pick', 'Free. Drop work here, or pick a line to start.');
  pick.type = 'button';
  pick.setAttribute('aria-expanded', 'false');
  const list = h('div', 'sc-pick');
  list.hidden = true;
  list.setAttribute('role', 'menu');
  for (const t of lines) {
    const d = handOutOf(host, p, t, l)!;
    const b = h('button', 'sc-pick-line');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.title = d.says;
    b.append(h('span', 'rm-key', t.key ?? 'Mixed'), h('b', undefined, t.title), h('span', 'sc-line', [`${t.open} open`, `likely ${minutesText(t.likely)}`, t.first ? `first ${t.first.key}` : ''].filter(Boolean).join(' · ')));
    b.addEventListener('click', () => hand(d));
    list.appendChild(b);
  }
  pick.addEventListener('click', () => {
    list.hidden = !list.hidden;
    pick.setAttribute('aria-expanded', String(!list.hidden));
  });
  el.append(pick, list);
  return el;
}

/** The dock beside the schedule: each drawn program's lines no builder carries, in view while the schedule scrolls. None on a phone, which keeps its tray under each program. */
export function renderDock(host: ScheduleHost): HTMLElement | undefined {
  const shown = host.data.programs.filter((p) => (!host.program || p.id === host.program) && (!p.folded || (host.program !== undefined && p.lanes.length)));
  const parts = shown.flatMap((p) => {
    const lines = linesOf(host, p);
    if (!lines.length) return [];
    const sec = h('section', 'sc-dsec');
    sec.dataset['program'] = p.id;
    const slot = openSlot(p);
    const out = lines.map((t) => handOutOf(host, p, t, slot));
    const head = h('div', 'sc-tray-head');
    const said = !p.steer ? 'You may read this program, not steer it.'
      : p.lanes.some((l) => l.held) ? 'No free slot while the limit holds.'
      : !slot ? 'Every slot has a builder; a line starts when one frees up.'
      : out.some(Boolean) ? 'Drag one onto a free slot, or hand it out.'
      : dropLine(p, lines[0]!, slot).says;
    head.append(h('b', undefined, `${p.name} · ${lines.length} line${lines.length === 1 ? '' : 's'}`), h('span', undefined, said));
    sec.appendChild(head);
    lines.forEach((t, n) => sec.appendChild(lineCard(host, t, out[n])));
    return [sec];
  });
  if (!parts.length) return undefined;
  const el = h('div', 'sc-dock');
  el.append(h('h2', 'sc-dock-head', 'Ready to start'), ...parts);
  return el;
}

/** One line in a tray: its initiative, how much is in it, its first ready item, and what keeps it waiting; with Hand out when a free slot takes it. */
export function lineCard(host: Pick<ScheduleHost, 'open' | 'hand'>, t: ScheduleLine, out?: HandOut): HTMLElement {
  const el = h('article', 'sc-line-card');
  if (t.key) el.dataset['line'] = t.key;
  el.tabIndex = 0;
  const top = h('div', 'sc-top');
  top.append(h('span', 'rm-key', t.key ?? 'Mixed'), ...(t.horizon ? [h('span', 'sc-when', capital(t.horizon))] : []));
  el.append(top, h('b', 'sc-title', t.title));
  el.appendChild(h('span', 'sc-line', [`${t.open} open`, `likely ${minutesText(t.likely)}`, t.atRest ? `${t.atRest} paused` : ''].filter(Boolean).join(' · ')));
  if (t.first) el.appendChild(h('span', 'sc-line', `First: #${t.first.rank} ${t.first.key} ${t.first.title}`));
  if (t.blocks) el.appendChild(h('span', 'sc-line bad', t.blocks));
  if (t.frees > 1) el.appendChild(h('span', 'sc-line', `Frees up to ${t.frees} at once`));
  const hand = host.hand;
  if (out && hand) {
    const b = h('button', 'sc-act primary sc-hand', 'Hand out');
    b.type = 'button';
    b.title = out.says;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      b.disabled = true;
      hand(out);
    });
    el.appendChild(b);
  }
  const go = t.first?.key ?? t.key;
  if (go) {
    el.addEventListener('click', (e) => {
      if (!(e.target as Element).closest('button')) host.open(go);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target === el) host.open(go);
    });
  }
  return el;
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Programs no builder works, one row each. */
function foldedRows(folded: readonly ScheduleProgram[]): HTMLElement {
  const el = h('div', 'sc-folded');
  el.appendChild(h('h3', undefined, 'Other programs'));
  for (const p of folded) {
    const row = h('div', 'sc-fold');
    const said = ['Nobody building.', p.shipped.length ? `${p.shipped.map((s) => s.key).slice(0, 3).join(', ')} shipped today.` : '', p.tray[0]?.first ? `Next: ${p.tray[0].first.key} ${p.tray[0].first.title}.` : ''].filter(Boolean).join(' ');
    row.append(h('b', undefined, p.name), h('span', 'sc-sum', `${p.open} open`), h('span', undefined, said));
    el.appendChild(row);
  }
  return el;
}

/** How to read the Schedule, or Ranked, behind the bar's help button. */
export function scheduleLegend(d: ScheduleData, ranked: boolean): string {
  const look = ranked
    ? "Ranked lists open work in each program's lineup. #n is an item's rank in its program."
    : "A lane is a builder slot, carrying an order in the program's lineup. Right of now, a card is as wide as its likely time; the hatched end runs to its late time. #n is an item's rank in its program.";
  return `${look} ${d.times}`;
}

/** The phone: each lane as its card at work and the next two, then the tray; other programs as rows. */
function phone(host: ScheduleHost, open: readonly ScheduleProgram[], folded: readonly ScheduleProgram[]): HTMLElement {
  const el = h('div', 'sc-phone');
  for (const p of open) {
    const sec = h('section', 'sc-psec');
    sec.appendChild(programHead(p));
    for (const l of p.lanes) {
      sec.appendChild(laneHead(l, p));
      if (l.kind === 'free') sec.appendChild(freeSlot(host, p, l));
      const cards = l.cards.map((k) => p.cards[k]).filter((c) => c && matches(host.words, c.key, c.title));
      for (const c of cards.slice(0, PHONE_CARDS)) sec.appendChild(scheduleCard(c!, host, { lane: l, compact: true }));
      if (cards.length > PHONE_CARDS) sec.appendChild(h('span', 'sc-sum', `+${cards.length - PHONE_CARDS} more · likely done in ${minutesText(l.likely)}, late ${minutesText(l.late)}`));
      else if (cards.length) sec.appendChild(h('span', 'sc-sum', `likely done in ${minutesText(l.likely)}, late ${minutesText(l.late)}`));
    }
    const lines = p.tray.filter((t) => matches(host.words, t.key, t.title));
    if (lines.length) {
      sec.appendChild(h('span', 'sc-kind', `Ready to start · ${lines.length} line${lines.length === 1 ? '' : 's'}`));
      for (const t of lines.slice(0, PHONE_LINES)) sec.appendChild(lineCard(host, t, handOutOf(host, p, t, openSlot(p))));
      if (lines.length > PHONE_LINES) sec.appendChild(h('span', 'sc-sum', `+${lines.length - PHONE_LINES} more lines`));
    }
    el.appendChild(sec);
  }
  if (folded.length) el.appendChild(foldedRows(folded));
  return el;
}
