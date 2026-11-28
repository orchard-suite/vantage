/**
 * The timeline look: a row per item on one scale of days, grouped by lane.
 * Before today a bar runs from when the item began to when it finished,
 * from proof, a closed ticket, or a person's word (drawn hollow). After
 * today a band runs from its median forecast to its 85th percentile. A
 * milestone stands as a line, and the chain that sets it is ringed. No
 * date on it was typed as a plan.
 */
import { RULES } from '../style.ts';
import { textWidth } from '../text/measure.ts';
import { dayNumber, dayText, fit, isLate, isOpen, shortDay, toneOf } from './common.ts';
import type { Mark, RoadmapData, RoadmapItem, RoadmapLayout } from './types.ts';

const R = RULES.roadmap;
const TL = R.timeline;
const T = R.text;
const WEEK = 7;
/** A span longer than this many days ticks by month, not by week. */
const WEEKLY_MAX_DAYS = 120;

/** The first and last day on the scale, as day numbers: the recent past the items reach, to the furthest forecast or promise. */
export function roadmapWindow(data: RoadmapData): { start: number; end: number } {
  const today = dayNumber(data.today);
  const floor = today - TL.reach;
  const recent = today - TL.history;
  const starts = data.items.flatMap((i) => (isOpen(i) ? [i.began] : i.ended && dayNumber(i.ended) >= recent ? [i.began ?? i.ended] : [])).filter((d): d is string => d !== undefined).map(dayNumber);
  const start = Math.max(floor, Math.min(today - WEEK, ...starts)) - 1;
  const ends = data.items.flatMap((i) => (isOpen(i) ? [i.forecast?.p85, i.promised, i.planned?.end] : [])).concat(data.milestone ? [data.milestone.date, data.milestone.p85] : []);
  const end = Math.min(today + TL.reach, Math.max(today + TL.ahead, ...ends.filter((d): d is string => d !== undefined).map(dayNumber))) + 1;
  return { start, end };
}

/** Whether an item has a place on the scale: open, or finished inside it. */
export function onScale(i: RoadmapItem, start: number): boolean {
  if (isOpen(i)) return true;
  return i.class === 'done' && i.ended !== undefined && dayNumber(i.ended) >= start;
}

export function layoutTimeline(data: RoadmapData): RoadmapLayout {
  const { start, end } = roadmapWindow(data);
  const x0 = R.pad + TL.label;
  const perDay = TL.chart / (end - start);
  const X = (day: string | number): number => x0 + ((typeof day === 'number' ? day : dayNumber(day)) - start) * perDay;
  const xEnd = x0 + TL.chart;
  const today = dayNumber(data.today);
  const marks: Mark[] = [];
  const boxes: RoadmapLayout['boxes'][number][] = [];
  const top = R.pad + TL.axis;
  let y = top;
  const critical = new Set(data.milestone?.path ?? []);
  const earlier = data.items.filter((i) => i.class === 'done' && !onScale(i, start));
  for (const lane of data.lanes.concat(data.items.some((i) => !data.lanes.some((l) => l.id === i.lane)) ? [{ id: '', text: 'No lane' }] : [])) {
    const rows = data.items.filter((i) => (data.lanes.some((l) => l.id === i.lane) ? i.lane === lane.id : lane.id === '') && onScale(i, start));
    if (!rows.length) continue;
    marks.push({ t: 'group', label: { x: R.pad, y: y + TL.group - T.small / 2 - 2, text: lane.text.toUpperCase() }, y, w: xEnd - R.pad });
    y += TL.group;
    for (const i of rows) {
      row(i, y);
      y += TL.row;
    }
  }
  function row(i: RoadmapItem, ry: number): void {
    const mid = ry + TL.row / 2;
    const keyW = textWidth(i.key, T.small, 'regular') + R.lanes.inset / 2;
    marks.push({ t: 'row', key: i.key, ...(i.url ? { url: i.url } : {}), keyLabel: { x: R.pad, y: mid + T.small / 2 - 1, text: i.key }, title: { x: R.pad + keyW, y: mid + T.body / 2 - 1, text: fit(i.title, T.body, critical.has(i.key) ? 'semibold' : 'regular', TL.label - keyW - R.lanes.inset) }, strong: critical.has(i.key), y: ry, h: TL.row });
    boxes.push({ id: i.key, name: `${i.key} ${i.title}`, x: R.pad, y: ry, w: xEnd - R.pad, h: TL.row });
    const tone = toneOf(i, data);
    const by = mid - TL.bar / 2;
    let left = Infinity;
    let right = -Infinity;
    const clamp = (x: number): number => Math.min(xEnd, Math.max(x0, x));
    if (i.began !== undefined || i.ended !== undefined) {
      const a = clamp(X(i.began ?? i.ended!));
      const b = clamp(i.ended ? X(dayNumber(i.ended) + 1) : X(today));
      marks.push({ t: 'bar', key: i.key, tone: i.ended ? 'done' : tone, attested: i.endedBy === 'attested', x: a, y: by, w: Math.max(b - a, perDay), h: TL.bar });
      left = a;
      right = a + Math.max(b - a, perDay);
    }
    if (isOpen(i) && !i.ended && i.forecast) {
      const a = clamp(Math.max(X(today), i.began ? X(i.began) : -Infinity));
      const b = clamp(X(dayNumber(i.forecast.p85) + 1));
      marks.push({ t: 'band', key: i.key, tone, x: a, y: mid - TL.band / 2, w: Math.max(b - a, perDay), h: TL.band, mid: clamp(X(dayNumber(i.forecast.p50) + 1)), lead: i.began === undefined });
      left = Math.min(left, a);
      right = Math.max(right, b);
      if (dayNumber(i.forecast.p85) >= end) marks.push({ t: 'note', label: { x: xEnd, y: mid - TL.band, text: `85% ${shortDay(i.forecast.p85)} →`, anchor: 'end' }, tone: 'muted' });
    } else if (isOpen(i) && !i.ended && i.began === undefined) {
      marks.push({ t: 'note', label: { x: X(today) + R.lanes.inset / 2, y: mid + T.small / 2 - 1, text: 'no forecast yet' }, tone: 'muted' });
    }
    const plan = i.planned;
    if (plan?.start !== undefined || plan?.end !== undefined) {
      const a = clamp(X(plan.start ?? plan.end!));
      const b = clamp(X(dayNumber(plan.end ?? plan.start!) + 1));
      marks.push({ t: 'plan', key: i.key, x: a, y: by + TL.bar + R.ring, w: Math.max(b - a, perDay), h: R.ring });
    }
    if (i.promised !== undefined && dayNumber(i.promised) >= start && dayNumber(i.promised) <= end) marks.push({ t: 'promise', x: X(dayNumber(i.promised) + 1), y: by - R.nudge / 2, h: TL.bar + R.nudge, late: isOpen(i) && isLate(i) });
    if (critical.has(i.key) && right > left) marks.push({ t: 'ring', critical: true, x: left - R.ring, y: by - R.ring, w: right - left + 2 * R.ring, h: TL.bar + 2 * R.ring });
  }
  if (earlier.length) {
    marks.push({ t: 'note', label: { x: R.pad, y: y + TL.row / 2 + T.small / 2, text: `${earlier.length} more finished before ${shortDay(dayText(start + 1))} or with no date, on the list` }, tone: 'muted' });
    y += TL.row;
  }
  const bottom = y + R.lanes.cardGap;
  ticks(marks, start, end, X, top, bottom, X(today));
  marks.push({ t: 'today', x: X(today), y1: top - TL.axis / 2, y2: bottom, label: { x: X(today), y: top - TL.axis / 2 - R.nudge, text: 'Today', anchor: 'middle' } });
  const m = data.milestone;
  let height = bottom + R.pad;
  if (m?.date !== undefined && dayNumber(m.date) <= end) {
    const mx = X(dayNumber(m.date) + 1);
    const risk = m.atRisk && m.p85 ? `, at risk: 85% lands ${shortDay(m.p85)}` : '';
    marks.push({ t: 'milestone', x: mx, y: bottom + TL.diamond + R.nudge, size: TL.diamond, atRisk: m.atRisk, label: { x: mx - TL.diamond - R.gap, y: bottom + TL.diamond + R.gap, text: `${m.title}, ${shortDay(m.date)}${risk}`, anchor: 'end' }, line: { y1: top, y2: bottom } });
    height = bottom + TL.foot + R.pad;
  }
  return { look: 'timeline', width: xEnd + R.pad, height, marks, boxes };
}

/** Week lines on Mondays, or month lines on the first, each with its day. */
function ticks(marks: Mark[], start: number, end: number, X: (d: number) => number, top: number, bottom: number, now: number): void {
  const monthly = end - start > WEEKLY_MAX_DAYS;
  let last = -Infinity;
  for (let d = start + 1; d < end; d++) {
    const text = dayText(d);
    const monday = new Date(Date.parse(text)).getUTCDay() === 1;
    if (monthly ? !text.endsWith('-01') : !monday) continue;
    if (X(d) - last < TL.tickRoom) continue;
    last = X(d);
    // A day under the Today flag keeps its line and gives up its words.
    const word = X(d) > now - TL.tickRoom && X(d) < now + TL.tickRoom / 2 ? '' : monthly ? shortDay(text).split(' ')[0]! : shortDay(text);
    marks.push({ t: 'tick', x: X(d), y1: top, y2: bottom, label: { x: X(d) + R.nudge, y: top - R.gap, text: word } });
  }
}
