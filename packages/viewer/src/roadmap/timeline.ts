/**
 * The timeline look as a page: a row per item, its name pinned at the left
 * and the dates pinned on top while the bars scroll beneath. Before today a
 * bar runs from when it began to when it finished (hollow when a person's
 * word is all that says so); after today a band runs from its median to its
 * 85th percentile forecast. The scale is a week, a month, or a quarter.
 */
import { dayNumber, dayText, isLate, isOpen, onScale, roadmapWindow, shortDay, toneOf, type RoadmapData, type RoadmapItem } from '@vantage/layout/core';
import { h } from '../dom.ts';

export const SCALES = [
  { id: 'week', text: 'Week', day: 32 },
  { id: 'month', text: 'Month', day: 10 },
  { id: 'quarter', text: 'Quarter', day: 3.5 },
] as const;
export type Scale = (typeof SCALES)[number]['id'];

/** The scale that shows the whole span without crowding: a week for a few weeks, a quarter for half a year and more. */
export function scaleFor(data: RoadmapData): Scale {
  const { start, end } = roadmapWindow(data);
  const span = end - start;
  return span <= 49 ? 'week' : span <= 150 ? 'month' : 'quarter';
}

export interface TimelineHost {
  readonly data: RoadmapData;
  readonly scale: Scale;
  item(key: string): void;
}

/** Position and width as CSS on one element. */
function at(el: HTMLElement, left: number, width?: number): HTMLElement {
  el.style.left = `${left}px`;
  if (width !== undefined) el.style.width = `${Math.max(width, 3)}px`;
  return el;
}

export function renderTimeline(host: TimelineHost, scroller: HTMLElement): HTMLElement {
  const { data } = host;
  const { start, end } = roadmapWindow(data);
  // A scale never leaves the track narrower than the room it has: a short plan stretches to fill it.
  const room = scroller.clientWidth - Math.min(300, scroller.clientWidth / 2);
  const day = Math.max(SCALES.find((s) => s.id === host.scale)!.day, room / (end - start));
  const width = Math.round((end - start) * day);
  const x = (d: number | string): number => ((typeof d === 'string' ? dayNumber(d) : d) - start) * day;
  const today = dayNumber(data.today);
  const grid = h('div', 'rm-tl');
  grid.style.gridTemplateColumns = `var(--rm-name, minmax(180px, 300px)) ${width}px`;
  // Ticks: Mondays at a week's scale, the first of each month otherwise.
  const ticks: { at: number; text: string }[] = [];
  for (let d = start + 1; d < end; d++) {
    const text = dayText(d);
    const first = text.endsWith('-01');
    const monday = new Date(Date.parse(text)).getUTCDay() === 1;
    if (host.scale === 'week' ? monday : first) ticks.push({ at: x(d), text: host.scale === 'week' ? shortDay(text) : shortDay(text).split(' ')[0]! + (text.slice(5, 7) === '01' ? ` ${text.slice(0, 4)}` : '') });
  }
  const corner = h('div', 'rm-tl-corner', `${data.items.filter(isOpen).length} open`);
  const axis = h('div', 'rm-tl-axis');
  for (const t of ticks) axis.appendChild(at(h('span', 'rm-tl-tick', t.text), t.at));
  axis.appendChild(at(h('span', 'rm-tl-flag', 'Today'), x(today) + day / 2));
  grid.append(corner, axis);
  const critical = new Set(data.milestone?.path ?? []);
  const m = data.milestone;
  const lines = (track: HTMLElement): void => {
    for (const t of ticks) track.appendChild(at(h('span', 'rm-tl-line'), t.at));
    track.appendChild(at(h('span', 'rm-tl-today'), x(today) + day / 2));
    if (m?.date) track.appendChild(at(h('span', `rm-tl-ms${m.atRisk ? ' risk' : ''}`), x(m.date) + day));
  };
  const lanes = data.lanes.concat(data.items.some((i) => !data.lanes.some((l) => l.id === i.lane)) ? [{ id: '', text: 'No lane' }] : []);
  for (const lane of lanes) {
    const rows = data.items.filter((i) => (data.lanes.some((l) => l.id === i.lane) ? i.lane === lane.id : lane.id === '') && onScale(i, start));
    if (!rows.length) continue;
    grid.appendChild(wrapped('rm-tl-group', lane.text));
    for (const i of rows) grid.append(name(i, critical.has(i.key), host), track(i));
  }
  function track(i: RoadmapItem): HTMLElement {
    const tone = toneOf(i, data);
    const el = h('div', `rm-tl-track rm-t-${i.ended ? 'done' : tone}`);
    lines(el);
    let left = Infinity;
    let right = -Infinity;
    if (i.began !== undefined || i.ended !== undefined) {
      const a = x(i.began ?? i.ended!);
      const b = i.ended ? x(i.ended) + day : x(today) + day / 2;
      el.appendChild(at(h('span', `rm-tl-bar${i.endedBy === 'attested' ? ' hollow' : ''}`), a, b - a));
      left = a;
      right = b;
    }
    if (isOpen(i) && !i.ended && i.forecast) {
      const a = Math.max(x(today) + day / 2, i.began ? x(i.began) : -Infinity);
      const mid = x(i.forecast.p50) + day;
      const b = x(i.forecast.p85) + day;
      el.appendChild(at(h('span', `rm-tl-band ${i.began === undefined ? 'lead' : 'near'}`), a, mid - a));
      el.appendChild(at(h('span', 'rm-tl-band'), mid, b - mid));
      el.appendChild(at(h('span', 'rm-tl-mid'), mid));
      el.title = `${i.key}: 50% by ${shortDay(i.forecast.p50)}, 85% by ${shortDay(i.forecast.p85)}`;
      left = Math.min(left, a);
      right = Math.max(right, b);
    } else if (isOpen(i) && !i.ended && i.began === undefined) {
      el.appendChild(at(h('span', 'rm-tl-note', 'no forecast yet'), x(today) + day));
    }
    if (i.planned?.start || i.planned?.end) {
      const a = x(i.planned.start ?? i.planned.end!);
      el.appendChild(at(h('span', 'rm-tl-plan'), a, x(i.planned.end ?? i.planned.start!) + day - a));
    }
    if (i.promised) el.appendChild(at(h('span', `rm-tl-promise${isOpen(i) && isLate(i) ? ' late' : ''}`), x(i.promised) + day));
    if (critical.has(i.key) && right > left) el.appendChild(at(h('span', 'rm-tl-ring'), left - 4, right - left + 8));
    el.addEventListener('click', () => host.item(i.key));
    return el;
  }
  const earlier = data.items.filter((i) => i.class === 'done' && !onScale(i, start)).length;
  if (earlier) grid.appendChild(wrapped('rm-tl-foot', `${earlier} more finished before ${shortDay(dayText(start + 1))} or with no date; the list has them.`));
  if (m) grid.appendChild(wrapped(`rm-tl-foot${m.atRisk ? ' risk' : ''}`, `${m.title}${m.date ? `, ${shortDay(m.date)}` : ''}${m.p85 ? `: 85% lands ${shortDay(m.p85)}` : ''}${m.atRisk ? ', at risk' : ''}`));
  // Open on today, a little in from the left, so the recent past and what comes next both show.
  requestAnimationFrame(() => {
    scroller.scrollLeft = Math.max(0, x(today) - scroller.clientWidth / 4);
  });
  return grid;
}

/** A row across the whole grid whose words stay in view while the bars scroll beneath. */
function wrapped(cls: string, text: string): HTMLElement {
  const row = h('div', cls);
  row.appendChild(h('span', undefined, text));
  return row;
}

function name(i: RoadmapItem, critical: boolean, host: TimelineHost): HTMLElement {
  const b = h('button', `rm-tl-name${critical ? ' crit' : ''}`);
  b.type = 'button';
  b.append(h('span', 'rm-key', i.key), h('span', undefined, i.title));
  b.title = `${i.key} ${i.title}, ${i.stateText}`;
  b.addEventListener('click', () => host.item(i.key));
  return b;
}
