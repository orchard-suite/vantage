/**
 * The Schedule look (VAN-3166): a program's builders as lanes, each card
 * placed from now by its likely time in the program's one order, with
 * each lane's likely and late end; left of now a strip of what each lane
 * shipped today; under each program the tray of lines no builder carries;
 * and a program with no builder folded to one row. On a phone each lane
 * stacks as its card at work and the next two, then the tray. The names
 * stay pinned left and the hours on top; text keeps its size and the page
 * pans in time.
 */
import { HOUR, minutesText, scheduleSpan, type ScheduleData, type ScheduleLane, type ScheduleLine, type ScheduleProgram } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { laneHead, scheduleCard, type CardHost } from './schedule-card.ts';

/** Pixels to a minute of agent time on a laptop. */
export const PER_MINUTE = 4;
/** The narrowest a card is drawn, so its words never shrink. */
export const CARD_MIN = 220;
const GAP = 8;
/** The tray lines a phone shows before it counts the rest. */
const PHONE_LINES = 4;
/** The cards a phone shows of each lane: the one at work and the next two. */
const PHONE_CARDS = 3;

export interface ScheduleHost extends CardHost {
  readonly data: ScheduleData;
  /** Only this program, when the filter names one. */
  readonly program?: string;
  /** Only cards and lines whose key or title holds these words. */
  readonly words?: string;
  readonly phone: boolean;
}

/** Whether a card or a line matches the reader's words. */
export const matches = (words: string | undefined, ...texts: readonly (string | undefined)[]): boolean => !words || texts.some((t) => t?.toLowerCase().includes(words.toLowerCase()));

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
  grid.append(h('div', 'sc-c sc-ah', 'Builders · scroll for later'), h('div', 'sc-c sc-shiphead', 'Shipped today'), axis);
  for (const p of open) {
    grid.append(programHead(p), h('div', 'sc-c sc-pd', shippedWords(p)), h('div', 'sc-c sc-pt'));
    for (const l of p.lanes) {
      const head = h('div', 'sc-c sc-head');
      head.appendChild(laneHead(l, p));
      grid.append(head, doneStrip(l), laneTrack(host, p, l));
    }
    const tray = trayOf(host, p);
    if (tray) grid.appendChild(tray);
  }
  const wrap = h('div', 'sc-wrap');
  wrap.appendChild(grid);
  if (folded.length) wrap.appendChild(foldedRows(folded));
  return wrap;
}

function programHead(p: ScheduleProgram): HTMLElement {
  const el = h('div', 'sc-c sc-ph');
  el.appendChild(h('b', 'sc-pname', p.name));
  const at = p.lanes.filter((l) => l.builder?.live).length;
  el.appendChild(h('span', 'sc-sum', `${p.open} open · ${at} builder${at === 1 ? '' : 's'} at work`));
  if (p.cap !== undefined) el.appendChild(h('span', 'sc-limit', p.why ? `Limit ${p.cap}: ${p.why}` : `Runs ${p.cap} builder${p.cap === 1 ? '' : 's'} at once`));
  return el;
}

/** What the program shipped today that no lane carried. */
function shippedWords(p: ScheduleProgram): string {
  if (!p.shipped.length) return '';
  const keys = p.shipped.map((s) => s.key);
  return `Also shipped today: ${keys.slice(0, 8).join(', ')}${keys.length > 8 ? `, and ${keys.length - 8} more` : ''}.`;
}

function doneStrip(l: ScheduleLane): HTMLElement {
  const el = h('div', 'sc-c sc-done');
  for (const d of l.done) {
    const row = h(d.url ? 'a' : 'div', 'sc-dn');
    if (d.url && row instanceof HTMLAnchorElement) row.href = d.url;
    const what = h('span');
    what.append(h('span', 'rm-key', d.key), document.createTextNode(` ${d.title}`));
    row.append(what, h('span', 'sc-shipped', d.release ? `Shipped · ${d.release}` : 'Shipped'));
    el.appendChild(row);
  }
  return el;
}

/** A lane's cards from now, each at its likely start, never narrower than its words; the likely and late ends after them. */
function laneTrack(host: ScheduleHost, p: ScheduleProgram, l: ScheduleLane): HTMLElement {
  const el = h('div', 'sc-c sc-track');
  el.dataset['lane'] = l.id;
  el.appendChild(h('i', 'sc-now'));
  if (l.kind === 'free') {
    const slot = h('div', `sc-free${l.held ? ' held' : ''}`, l.held ? `Free slot. ${l.held} Nothing new starts here until it lifts.` : p.steer ? 'Free slot. Drop a line from the tray here to hand it out.' : 'Free slot.');
    slot.dataset['free'] = l.id;
    el.appendChild(slot);
  }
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

/** The lines no builder carries, under their program. */
function trayOf(host: ScheduleHost, p: ScheduleProgram): HTMLElement | undefined {
  const lines = p.tray.filter((t) => matches(host.words, t.key, t.title, t.first?.key, t.first?.title));
  if (!lines.length) return undefined;
  const el = h('div', 'sc-tray');
  el.dataset['program'] = p.id;
  const head = h('div', 'sc-tray-head');
  const free = p.lanes.some((l) => l.kind === 'free' && !l.held);
  head.append(h('b', undefined, `Ready to hand out · ${lines.length} line${lines.length === 1 ? '' : 's'}`), h('span', undefined, !p.steer ? 'You may read this program, not steer it.' : free ? 'Drag a line onto a free slot to hand it out.' : p.lanes.some((l) => l.held) ? 'No free slot while the limit holds.' : 'Every slot has a builder; a line starts when one frees up.'));
  const grid = h('div', 'sc-lines');
  for (const t of lines) grid.appendChild(lineCard(host, t));
  el.append(head, grid);
  return el;
}

/** One line in a tray: its outcome, how much is in it, its first ready item, and what keeps it waiting. */
export function lineCard(host: Pick<CardHost, 'open'>, t: ScheduleLine): HTMLElement {
  const el = h('article', 'sc-line-card');
  if (t.key) el.dataset['line'] = t.key;
  el.tabIndex = 0;
  const top = h('div', 'sc-top');
  top.append(h('span', 'rm-key', t.key ?? 'Mixed'), ...(t.horizon ? [h('span', 'sc-when', capital(t.horizon))] : []));
  el.append(top, h('b', 'sc-title', t.title));
  el.appendChild(h('span', 'sc-line', [`${t.open} open`, `likely ${minutesText(t.likely)}`, t.atRest ? `${t.atRest} at rest` : ''].filter(Boolean).join(' · ')));
  if (t.first) el.appendChild(h('span', 'sc-line', `First: #${t.first.rank} ${t.first.key} ${t.first.title}`));
  if (t.blocks) el.appendChild(h('span', 'sc-line bad', t.blocks));
  if (t.frees > 1) el.appendChild(h('span', 'sc-line', `Frees up to ${t.frees} at once`));
  const go = t.first?.key ?? t.key;
  if (go) {
    el.addEventListener('click', () => host.open(go));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') host.open(go);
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
    ? "Ranked lists open work in each program's one order. #n is an item's rank in its program."
    : "A lane is a builder slot, carrying an order or a hand-out in the program's one order. Right of now, a card is as wide as its likely time; the hatched end runs to its late time. #n is an item's rank in its program.";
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
      if (l.kind === 'free') sec.appendChild(h('div', `sc-free${l.held ? ' held' : ''}`, [l.done.length ? `${l.done.length} shipped today.` : '', 'Free slot.', l.held ? `${l.held}` : ''].filter(Boolean).join(' ')));
      const cards = l.cards.map((k) => p.cards[k]).filter((c) => c && matches(host.words, c.key, c.title));
      for (const c of cards.slice(0, PHONE_CARDS)) sec.appendChild(scheduleCard(c!, host, { lane: l, compact: true }));
      if (cards.length > PHONE_CARDS) sec.appendChild(h('span', 'sc-sum', `+${cards.length - PHONE_CARDS} more · likely done in ${minutesText(l.likely)}, late ${minutesText(l.late)}`));
      else if (cards.length) sec.appendChild(h('span', 'sc-sum', `likely done in ${minutesText(l.likely)}, late ${minutesText(l.late)}`));
    }
    const lines = p.tray.filter((t) => matches(host.words, t.key, t.title));
    if (lines.length) {
      sec.appendChild(h('span', 'sc-kind', `Ready to hand out · ${lines.length} line${lines.length === 1 ? '' : 's'}`));
      for (const t of lines.slice(0, PHONE_LINES)) sec.appendChild(lineCard(host, t));
      if (lines.length > PHONE_LINES) sec.appendChild(h('span', 'sc-sum', `+${lines.length - PHONE_LINES} more lines`));
    }
    el.appendChild(sec);
  }
  if (folded.length) el.appendChild(foldedRows(folded));
  return el;
}
