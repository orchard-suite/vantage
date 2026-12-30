/**
 * The roadmap as one timeline of its initiatives, as a page (VAN-3125): a lane
 * per initiative, its name, parts done, and landing day pinned at the left,
 * and its parts as bars on one scale that scrolls beneath the pinned dates.
 * A bar is solid to the day it finished, or to today while it is under way;
 * its landing window is striped; a bar not yet started is dashed; a red dot
 * says it waits on open work; finished work is faded, and goes back as far
 * as the reader does (VAN-3051). A lane opens its initiative as a path; a bar
 * opens its item. The lanes and bars are placed by the same code an export
 * uses, so the page and the picture agree. Lanes read by a field draw the
 * work itself, and in lanes by team each ends in its load over time
 * (VAN-3050).
 */
import { dayIn, dayNumber, dayText, hueName, laneFacts, loadBand, loadFacts, loadWordsAt, milestonesOf, outcomeLanes, roadmapWindow, shortDay, undatedOf, waitLines, type ItemFact, type ItemGap, type LaneField, type OutcomeLane, type PlanGap, type RoadmapData, type TeamLoad } from '@vantage/layout/core';
import { h } from '../dom.ts';
import type { Placed } from './earlier.ts';
import { renderLayers } from './layers.ts';
import { menu } from './menu.ts';
import { renderNavigator } from './navigator.ts';
import { pickBox, type Picks } from './pick.ts';
import { renderTray } from './tray.ts';

export const SCALES = [
  { id: 'week', text: 'Week', day: 32 },
  { id: 'month', text: 'Month', day: 10 },
  { id: 'quarter', text: 'Quarter', day: 3.5 },
] as const;
export type Scale = (typeof SCALES)[number]['id'];

/** A row of bars and a lane's padding, in pixels: the page's own sizes, since text here keeps the reader's size. */
const ROW = 34;
const PAD = 10;
/** How far in from a bar's start and top its pick box sits. */
const PICK_IN = 5;
/** A team's load along the foot of its lane: the columns' height, the room above them for their hours, and the narrowest column that shows them. */
const LOAD = 32;
const LOAD_HEAD = 18;
const LOAD_LABEL = 34;
/** Room the Today flag takes on the axis: a day this close gives up its words. */
const FLAG = 44;

/** The scale that shows the whole span without crowding: a week for a few weeks, a quarter for half a year and more. */
export function scaleFor(data: RoadmapData): Scale {
  const { start, end } = roadmapWindow(data);
  const span = end - start;
  return span <= 49 ? 'week' : span <= 150 ? 'month' : 'quarter';
}

/** The pixels a day takes at a scale. */
export const dayWidth = (scale: Scale): number => SCALES.find((s) => s.id === scale)!.day;

export interface TimelineHost {
  readonly data: RoadmapData;
  readonly scale: Scale;
  /** The first day to draw, when the reader went back before the recent past. */
  readonly since?: number;
  /** A newer copy of the same timeline, whose place the page keeps; else it opens on today. */
  readonly kept: boolean;
  /** Told where it drew. */
  placed(at: Placed): void;
  /** Whether there is work before a day, and brings it in; `busy` while it is being read. */
  readonly earlier: { has(start: number): boolean; show(): void; readonly busy: boolean };
  item(key: string): void;
  /** Opens an initiative as its path. */
  open(key: string): void;
  /** Opens a map's place to its initiatives. */
  openPlace?(id: string): void;
  /** The fields the lanes may be read by, the one they are, and what a pick does; none for a lane per epic. */
  readonly lanes?: { readonly fields: readonly LaneField[]; readonly on: string | undefined; pick(field: string | undefined): void };
  /** The scale's switch, set in the corner above the lane names. */
  readonly scales: HTMLElement;
  /** Steps the scale from the navigator: -1 shows more days, 1 fewer. */
  zoom(step: -1 | 1): void;
  /** Sets an item's plan from the tray; none when the reader may not write. */
  date?(key: string, start: string, end: string): void;
  /** The page's picks, when each open bar carries a box for its acts on many items (VAN-3168). */
  readonly picks?: Picks;
}

/** Position and width as CSS on one element. */
function at(el: HTMLElement, left: number, width?: number): HTMLElement {
  el.style.left = `${left}px`;
  if (width !== undefined) el.style.width = `${Math.max(width, 3)}px`;
  return el;
}

/** An initiative's color, as the kit's family variables. */
export function hued(el: HTMLElement, hue: number): HTMLElement {
  const f = hueName(hue);
  el.style.setProperty('--hue', `var(--${f}-stroke)`);
  el.style.setProperty('--hue-soft', `var(--${f}-soft)`);
  el.style.setProperty('--hue-line', `var(--${f}-soft-stroke)`);
  return el;
}

export function renderTimeline(host: TimelineHost, scroller: HTMLElement): HTMLElement {
  const { data } = host;
  const { start, end } = roadmapWindow(data, host.since);
  // A scale never leaves the track narrower than the room it has: a short plan stretches to fill it, once all its past is known.
  const room = scroller.clientWidth - Math.min(232, scroller.clientWidth / 2);
  const own = dayWidth(host.scale);
  const day = data.past ? own : Math.max(own, room / (end - start));
  host.placed({ start, day });
  const width = Math.round((end - start) * day);
  const x = (d: number): number => (d - start) * day;
  const today = dayNumber(data.today);
  const yours = new Set(data.waiting ?? []);
  const grid = h('div', 'rm-tl');
  const wrap = h('div', 'rm-tl-wrap');
  grid.style.gridTemplateColumns = `var(--rm-name, minmax(176px, 232px)) ${width}px`;
  // Ticks: Mondays at a week's scale, the first of each month otherwise.
  const ticks: { at: number; text: string }[] = [];
  for (let d = start + 1; d < end; d++) {
    const text = dayText(d);
    const first = text.endsWith('-01');
    const monday = new Date(Date.parse(text)).getUTCDay() === 1;
    if (host.scale === 'week' ? monday : first) ticks.push({ at: x(d), text: host.scale === 'week' ? dayIn(text, data.today) : shortDay(text).split(' ')[0]! + (text.slice(5, 7) === '01' ? ` ${text.slice(0, 4)}` : '') });
  }
  const lanes = outcomeLanes(data, start, day);
  const axis = h('div', 'rm-tl-axis');
  for (const t of ticks) axis.appendChild(at(h('span', 'rm-tl-tick', Math.abs(t.at - x(today)) < FLAG ? '' : t.text), t.at));
  axis.appendChild(at(h('span', 'rm-tl-flag', 'Today'), x(today) + day / 2));
  const corner = h('div', 'rm-tl-corner');
  corner.appendChild(host.scales);
  grid.append(corner, axis);
  const stones = milestonesOf(data);
  for (const m of stones) if (m.date) axis.appendChild(at(h('span', `rm-tl-stone${m.atRisk ? ' risk' : ''}`), x(dayNumber(m.date) + 1))).title = `${m.title}, ${shortDay(m.date)}${m.atRisk && m.p85 ? `: at risk, 85% lands ${shortDay(m.p85)}` : ''}`;
  for (const lane of lanes) grid.append(head(lane, host), track(lane));
  function track(lane: OutcomeLane): HTMLElement {
    const el = hued(h('div', 'rm-tl-track'), lane.hue);
    const foot = lane.load ? loadEl(lane.load, start, end, x) : undefined;
    el.style.height = `${Math.max(lane.tracks, 1) * ROW + 2 * PAD + (foot ? LOAD + LOAD_HEAD : 0)}px`;
    for (const t of ticks) el.appendChild(at(h('span', 'rm-tl-line'), t.at));
    // The initiative's own plan, and its forecast band, behind its parts (VAN-3053).
    if (lane.plan) el.appendChild(at(h('span', 'rm-tl-plan'), x(lane.plan.from), x(lane.plan.to) - x(lane.plan.from)));
    if (lane.band) el.appendChild(at(h('span', 'rm-tl-band'), x(lane.band.from), x(lane.band.to) - x(lane.band.from)));
    el.appendChild(at(h('span', 'rm-tl-today'), x(today) + day / 2));
    for (const m of stones) if (m.date) el.appendChild(at(h('span', `rm-tl-ms${m.atRisk ? ' risk' : ''}`), x(dayNumber(m.date) + 1)));
    for (const b of lane.bars) {
      const s = b.span;
      const bar = h('button', `rm-span ${s.kind}${b.opens ? ' opens' : ''}`);
      bar.type = 'button';
      bar.dataset['key'] = b.item.key;
      at(bar, x(s.start), x(s.end) - x(s.start));
      bar.style.top = `${PAD + b.track * ROW}px`;
      if (s.solidTo !== undefined && s.solidTo > s.start) at(bar.appendChild(h('i', 'rm-span-solid')), 0, x(s.solidTo) - x(s.start));
      if (s.window) at(bar.appendChild(h('i', 'rm-span-window')), x(s.window.from) - x(s.start), x(s.window.to) - x(s.window.from));
      if (b.blocked) bar.appendChild(h('i', 'rm-span-wait'));
      if (b.name.text) bar.appendChild(h('span', undefined, b.name.text));
      // The layers (VAN-3126): the agent at work, the reader's turn, and how sure finished work is.
      const grade = s.kind === 'done' ? GRADE[b.item.endedBy ?? 'attested'] : undefined;
      if (grade) bar.appendChild(h('i', `rm-span-grade ${grade}`)).title = grade;
      if (b.item.run && s.kind !== 'done') bar.appendChild(h('i', 'rm-span-agent')).title = `${b.item.run} works it`;
      if (yours.has(b.item.key)) bar.appendChild(h('i', 'rm-span-you', 'You'));
      const holes = (b.item.gaps ?? []).map((g) => GAP_WORDS[g]);
      if (holes.length) bar.appendChild(h('i', 'rm-gap')).title = holes.join(', ');
      const facts = (b.item.facts ?? []).filter((f) => f !== 'blocked').map((f) => FACT_WORDS[f]);
      const when = s.kind === 'done' ? `done ${dayIn(dayText(s.end - 1), data.today)}, ${grade}` : b.item.forecast ? `50% by ${shortDay(b.item.forecast.p50)}, 85% by ${shortDay(b.item.forecast.p85)}${b.item.forecast.held ? `; ${b.item.forecast.held}` : ''}` : 'no forecast yet';
      const marks = [b.blocked ? `waits on ${b.item.waitsOn.join(', ')}` : '', b.item.run && s.kind !== 'done' ? `${b.item.run} works it` : '', yours.has(b.item.key) ? 'waits on you' : '', ...facts, ...holes].filter(Boolean);
      bar.title = `${b.item.key} ${b.item.title}: ${b.item.stateText}, ${when}${marks.map((w) => `, ${w}`).join('')}`;
      bar.addEventListener('click', () => host.item(b.item.key));
      el.appendChild(bar);
      // The box sits on the bar's start, beside it in the track, since a button holds no box.
      if (host.picks && s.kind !== 'done') {
        bar.classList.add('picks');
        const box = at(el.appendChild(pickBox(b.item.key, host.picks, 'rm-tl-pick')), x(s.start) + PICK_IN);
        box.style.top = `${PAD + b.track * ROW + PICK_IN}px`;
      }
    }
    if (foot) el.appendChild(foot);
    return el;
  }
  if (!lanes.length) grid.appendChild(wrapped('rm-tl-foot', 'Nothing open, and nothing finished lately.'));
  for (const m of stones) grid.appendChild(wrapped(`rm-tl-foot ms${m.atRisk ? ' risk' : ''}`, `◆ ${m.title}${m.date ? `, ${shortDay(m.date)}` : ''}${m.p85 ? `: 85% lands ${shortDay(m.p85)}${m.held ? `; ${m.held}` : ''}` : ''}${m.atRisk ? ', at risk' : ''}`));
  const undated = undatedOf(data);
  // A day under a point on a lane's track, for a drop from the tray.
  const dayAt = (cx: number, cy: number): number | undefined => {
    const t = document.elementsFromPoint(cx, cy).find((e) => e.classList.contains('rm-tl-track'));
    if (!t) return undefined;
    return start + Math.floor((cx - t.getBoundingClientRect().left) / day);
  };

  const scale = SCALES.findIndex((s) => s.id === host.scale);
  const nav = renderNavigator({ start, end, lanes, scroller, width, name: () => corner.getBoundingClientRect().width, zoom: (step) => host.zoom(step), wider: scale < SCALES.length - 1, closer: scale > 0 });
  // In the bar that is always in view: a lane may be taller than the screen, and work long done stands at its top.
  if (host.earlier.has(start)) {
    const more = h('button', 'rm-back rm-tl-earlier', host.earlier.busy ? 'Reading…' : 'Earlier');
    more.type = 'button';
    more.title = `Earlier: show work finished before ${dayIn(dayText(start + 1), data.today)}`;
    more.setAttribute('aria-label', more.title);
    more.dataset['earlier'] = 'timeline';
    more.addEventListener('click', () => host.earlier.show());
    nav.prepend(more);
  }
  if (undated.length) nav.appendChild(renderTray(undated, { item: (k) => host.item(k), ...(host.date && data.author ? { date: host.date } : {}) }, dayAt));
  if (data.gaps?.length) nav.appendChild(planGapsMenu(data.gaps));
  if (host.lanes) nav.appendChild(lanesMenu(host.lanes));
  nav.appendChild(renderLayers(wrap));
  wrap.append(grid, nav);
  // Open on today, a little in from the left, so the recent past and what comes next both show.
  requestAnimationFrame(() => {
    if (!host.kept) scroller.scrollLeft = Math.max(0, x(today) - scroller.clientWidth / 4);
    drawWaits(grid, lanes);
  });
  return wrap;
}

/** A team's load (VAN-3050): a column a week as tall as its hours, the part this timeline draws filled in, red above the line of the hours it states. */
function loadEl(load: TeamLoad, start: number, end: number, x: (d: number) => number): HTMLElement | undefined {
  const band = loadBand(load, start, end);
  if (!band.columns.length) return undefined;
  const el = h('div', 'rm-load');
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `${load.name}, load: ${load.words}`);
  el.style.height = `${LOAD}px`;
  for (const c of band.columns) {
    const w = x(c.to) - x(c.from) - 2;
    const col = at(el.appendChild(h('span', `rm-load-week${c.over ? ' over' : ''}`)), x(c.from) + 1, w);
    col.style.height = `${c.need * LOAD}px`;
    col.title = c.title;
    col.appendChild(h('i')).style.height = `${c.here * LOAD}px`;
    if (c.over && band.line !== undefined) col.appendChild(h('b')).style.height = `${(c.need - band.line) * LOAD}px`;
    if (w >= LOAD_LABEL && c.need > 0) col.appendChild(h('em', undefined, c.text)).style.bottom = `${loadWordsAt(c, band.line, LOAD_HEAD / LOAD) * LOAD}px`;
  }
  if (band.line !== undefined) {
    const [first, last] = [band.columns[0]!, band.columns.at(-1)!];
    at(el.appendChild(h('span', 'rm-load-line')), x(first.from), x(last.to) - x(first.from)).style.bottom = `${band.line * LOAD}px`;
  }
  return el;
}

/** The Lanes menu: a lane per epic, or per value of a field. */
function lanesMenu({ fields, on, pick }: NonNullable<TimelineHost['lanes']>): HTMLElement {
  const m = menu('rm-lanes-by', `Lanes: ${fields.find((f) => f.id === on)?.text ?? (on ? on : 'Epic')}`);
  for (const f of [{ id: '', text: 'Epic' }, ...fields]) {
    const b = m.list.appendChild(h('button', 'rm-chip', f.text));
    b.type = 'button';
    b.setAttribute('aria-pressed', String((on ?? '') === f.id));
    b.addEventListener('click', () => pick(f.id || undefined));
  }
  return m.el;
}

/** An item's own gaps and facts (VAN-3126), in words. */
const GAP_WORDS: Record<ItemGap, string> = { 'no-parts': 'no parts yet', undated: 'no date and no forecast', 'wait-unheld': 'waits on work nobody holds' };
const FACT_WORDS: Record<ItemFact, string> = { stale: 'stale', quiet: 'quiet', blocked: 'blocked', unproven: 'awaits proof' };
const PLAN_GAP_WORDS: Record<PlanGap['kind'], string> = { 'milestone-late': 'Milestone late', 'decision-owes': 'Decision owes work', 'quiet-program': 'Quiet program', 'goal-unmoved': 'Goal nothing moves' };

/** The whole plan's gaps, a menu in the bottom bar: each names what it is about and what is missing. */
function planGapsMenu(gaps: readonly PlanGap[]): HTMLElement {
  const m = menu('rm-gaps rm-gap', 'Gaps', gaps.length);
  for (const g of gaps) {
    const one = m.list.appendChild(h('div', 'rm-gaps-one'));
    one.appendChild(h('em', undefined, PLAN_GAP_WORDS[g.kind]));
    const name = one.appendChild(h(g.url ? 'a' : 'span', undefined, `${g.key} ${g.title}`));
    if (g.url) (name as HTMLAnchorElement).href = g.url;
    name.title = g.why;
  }
  return m.el;
}

/** How sure finished work is (VAN-3079), as its mark names it. */
const GRADE = { proof: 'proven', approved: 'approved', ticket: 'attested', attested: 'attested' } as const;

const SVG = 'http://www.w3.org/2000/svg';

/** Each waits-on link between two bars as a line from the end of one to the start of the other, red when it will be late (VAN-3053). Placed from the bars as drawn. */
function drawWaits(grid: HTMLElement, lanes: readonly OutcomeLane[]): void {
  const lines = waitLines(lanes);
  if (!lines.length) return;
  const g = grid.getBoundingClientRect();
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'rm-tl-waits');
  svg.setAttribute('width', String(g.width));
  svg.setAttribute('height', String(g.height));
  const box = (key: string): DOMRect | undefined => grid.querySelector<HTMLElement>(`.rm-span[data-key="${CSS.escape(key)}"]`)?.getBoundingClientRect();
  for (const l of lines) {
    const a = box(l.from.item.key);
    const b = box(l.to.item.key);
    if (!a || !b) continue;
    const [x1, y1, x2, y2] = [a.right - g.left, a.top + a.height / 2 - g.top, b.left - g.left, b.top + b.height / 2 - g.top];
    const mid = (x1 + x2) / 2;
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`);
    p.setAttribute('class', l.late ? 'late' : '');
    const t = document.createElementNS(SVG, 'title');
    t.textContent = `${l.to.item.key} waits on ${l.from.item.key}${l.late ? `, which lands after ${l.to.item.key} needs it, ${shortDay(dayText(l.by!))}` : ''}`;
    p.appendChild(t);
    svg.appendChild(p);
  }
  grid.appendChild(svg);
}

/** A lane's head: its name, its parts done and when it lands, and a meter. An initiative's head opens its path; a place's opens its initiatives. */
function head(lane: OutcomeLane, host: TimelineHost): HTMLElement {
  const place = lane.place !== undefined && host.openPlace ? lane.place : undefined;
  const el = hued(h(lane.item || place !== undefined ? 'button' : 'div', 'rm-tl-head'), lane.hue);
  el.style.paddingLeft = `${16 + lane.depth * 14}px`;
  const meter = h('i', 'rm-tl-meter');
  meter.appendChild(h('b')).style.width = `${lane.total ? Math.round((100 * lane.done) / lane.total) : 0}%`;
  // Each fact keeps its words together; a narrow head breaks only between them.
  const facts = h('span');
  for (const [n, f] of laneFacts(lane).split(' · ').entries()) facts.append(...(n ? [' · '] : []), h('em', undefined, f));
  el.append(h('b', undefined, lane.name), facts, meter);
  if (lane.load) {
    const load = el.appendChild(h('span', `rm-load-facts${lane.load.weeks.some((w) => w.over) ? ' over' : ''}`, loadFacts(lane.load)));
    load.title = `${lane.name}: ${lane.load.words}`;
  }
  const item = lane.item;
  if (place !== undefined) {
    (el as HTMLButtonElement).type = 'button';
    el.title = `${lane.name}: open its epics`;
    el.addEventListener('click', () => host.openPlace!(place));
  } else if (item) {
    (el as HTMLButtonElement).type = 'button';
    el.title = `${item.key} ${item.title}: open its path`;
    el.addEventListener('click', () => host.open(item.key));
  }
  return el;
}

/** A row across the whole grid whose words stay in view while the bars scroll beneath. */
function wrapped(cls: string, text: string): HTMLElement {
  const row = h('div', cls);
  row.appendChild(h('span', undefined, text));
  return row;
}
