/**
 * The roadmap as one timeline of its outcomes (VAN-3125), for an export:
 * a lane per outcome, its name, parts done, and landing day at the left,
 * and its parts as bars on one scale of days. A bar is solid to the day it
 * finished, or to today while it is under way; its landing window, the
 * median to the 85th percentile forecast, is striped; a bar not yet started
 * is dashed. A milestone stands as a line. No date on it was typed as a plan.
 */
import { RULES } from '../style.ts';
import { dayNumber, dayText, fit, isOpen, shortDay } from './common.ts';
import { outcomeLanes, spanOf } from './outcomes.ts';
import type { Mark, RoadmapData, RoadmapLayout } from './types.ts';

const R = RULES.roadmap;
const TL = R.timeline;
const T = R.text;
const WEEK = 7;
/** A span longer than this many days ticks by month, not by week. */
const WEEKLY_MAX_DAYS = 120;

/** The first and last day on the scale, as day numbers: the recent past the bars reach, to the furthest forecast or promise. */
export function roadmapWindow(data: RoadmapData): { start: number; end: number } {
  const today = dayNumber(data.today);
  const recent = today - TL.history;
  // Only what stands as a bar sets the scale: a part of a drawn item, or an item with no drawn parts. An outcome's own span is its lane's.
  const keys = new Set(data.items.map((i) => i.key));
  const parents = new Set(data.items.flatMap((i) => (i.parent && keys.has(i.parent) ? [i.parent] : [])));
  const bars = data.items.filter((i) => (i.parent && keys.has(i.parent)) || !parents.has(i.key));
  const spans = bars.map((i) => spanOf(i, today)).filter((s) => s !== undefined && (s.kind !== 'done' || s.end > recent));
  const start = Math.max(today - TL.reach, Math.min(today - WEEK, ...spans.map((s) => s!.start))) - 1;
  const ends = data.items.flatMap((i) => (isOpen(i) ? [i.promised, i.planned?.end] : [])).concat(data.milestone ? [data.milestone.date, data.milestone.p85] : []);
  const end = Math.min(today + TL.reach, Math.max(today + TL.ahead, ...spans.map((s) => s!.end), ...ends.filter((d): d is string => d !== undefined).map(dayNumber))) + 1;
  return { start, end };
}

/** Words for when an outcome lands: the day it did, or its 85% day. */
export const landsWords = (l: { readonly lands?: string; readonly landed: boolean }): string => (l.lands ? `${l.landed ? 'landed' : 'lands'} ${shortDay(l.lands)}` : 'no forecast yet');

export function layoutTimeline(data: RoadmapData): RoadmapLayout {
  const { start, end } = roadmapWindow(data);
  const x0 = R.pad + TL.head;
  const perDay = TL.chart / (end - start);
  const X = (day: number): number => x0 + (day - start) * perDay;
  const xEnd = x0 + TL.chart;
  const clamp = (x: number): number => Math.min(xEnd, Math.max(x0, x));
  const today = dayNumber(data.today);
  const marks: Mark[] = [];
  const boxes: RoadmapLayout['boxes'][number][] = [];
  const top = R.pad + TL.axis;
  let y = top;
  const lanes = outcomeLanes(data, start, perDay);
  for (const lane of lanes) {
    const h = Math.max(TL.laneMin, lane.tracks * TL.row + 2 * TL.lanePad);
    const inset = R.pad + TL.stripe + lane.depth * TL.indent;
    const room = TL.head - TL.stripe - lane.depth * TL.indent - R.gap * 2;
    const facts = `${lane.done} of ${lane.total} done · ${landsWords(lane)}`;
    const meterY = y + TL.lanePad + T.head + R.gap + T.small + R.gap;
    marks.push({
      t: 'outcome',
      ...(lane.item ? { key: lane.item.key, ...(lane.item.url ? { url: lane.item.url } : {}) } : {}),
      hue: lane.hue,
      x: R.pad,
      y,
      w: xEnd - R.pad,
      h,
      name: { x: inset, y: y + TL.lanePad + T.head, text: fit(lane.name, T.head, 'semibold', room) },
      facts: { x: inset, y: y + TL.lanePad + T.head + R.gap + T.small - 2, text: fit(facts, T.small, 'regular', room) },
      ...(lane.total ? { meter: { x: inset, y: meterY, w: room, h: TL.meter, share: lane.done / lane.total } } : {}),
    });
    if (lane.item) boxes.push({ id: lane.item.key, name: `${lane.item.key} ${lane.item.title}`, x: R.pad, y, w: TL.head, h });
    for (const b of lane.bars) {
      const by = y + TL.lanePad + b.track * TL.row + (TL.row - TL.bar) / 2;
      const a = clamp(X(b.span.start));
      const w = Math.max(clamp(X(b.span.end)) - a, perDay);
      marks.push({
        t: 'span',
        key: b.item.key,
        ...(b.item.url ? { url: b.item.url } : {}),
        hue: lane.hue,
        kind: b.span.kind,
        ...(b.span.solidTo !== undefined ? { solid: clamp(X(b.span.solidTo)) } : {}),
        ...(b.span.window ? { window: { x: clamp(X(b.span.window.from)), w: clamp(X(b.span.window.to)) - clamp(X(b.span.window.from)) } } : {}),
        blocked: b.blocked,
        opens: b.opens,
        label: { x: a + R.outcomes.labelPad + (b.blocked ? R.outcomes.blockRoom : 0), y: by + TL.bar / 2 + T.small / 2 - 1, text: b.name.text },
        x: a,
        y: by,
        w,
        h: TL.bar,
      });
      boxes.push({ id: b.item.key, name: `${b.item.key} ${b.item.title}`, x: a, y: by, w, h: TL.bar });
    }
    y += h + TL.laneGap;
  }
  const earlier = lanes.reduce((n, l) => n + l.earlier, 0);
  if (earlier) {
    marks.push({ t: 'note', label: { x: R.pad, y: y + TL.row / 2 + T.small / 2, text: `${earlier} more finished before ${shortDay(dayText(start + 1))}, on the list` }, tone: 'muted' });
    y += TL.row;
  }
  if (!lanes.length) {
    marks.push({ t: 'note', label: { x: R.pad, y: y + TL.row, text: 'Nothing open and nothing finished lately.' }, tone: 'muted' });
    y += TL.row * 2;
  }
  const bottom = y;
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
