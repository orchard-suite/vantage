/**
 * The roadmap as one timeline of its initiatives (VAN-3125), for an export:
 * a lane per initiative, its name, parts done, and landing day at the left,
 * and its parts as bars on one scale of days. A bar is solid to the day it
 * finished, or to today while it is under way; its landing window, the
 * median to the 85th percentile forecast, is striped; a bar not yet started
 * is dashed. In lanes by team each lane ends in the team's load, a column
 * a week against the hours it states (VAN-3050). A milestone stands as a line. No date on it was typed as a plan.
 */
import { RULES } from '../style.ts';
import { dayNumber, dayText, fit, isOpen, shortDay, WEEK } from './common.ts';
import { loadBand, loadFacts, loadWordsAt } from './load.ts';
import { laneFacts, outcomeLanes, spanOf, type Span } from './outcomes.ts';
import { milestonesOf, undatedOf, waitLines } from './plan.ts';
import type { Mark, RoadmapData, RoadmapLayout } from './types.ts';

const R = RULES.roadmap;
const TL = R.timeline;
const T = R.text;
/** A span longer than this many days ticks by month, not by week. */
const WEEKLY_MAX_DAYS = 120;

/** Where each bar sits: only what stands as a bar sets the scale, a part of a drawn item, or an item with no drawn parts. An initiative's own span is its lane's. */
function barSpans(data: RoadmapData): Span[] {
  const today = dayNumber(data.today);
  const keys = new Set(data.items.map((i) => i.key));
  const parents = new Set(data.items.flatMap((i) => (i.parent && keys.has(i.parent) ? [i.parent] : [])));
  const bars = data.items.filter((i) => (i.parent && keys.has(i.parent)) || !parents.has(i.key));
  return bars.map((i) => spanOf(i, today)).filter((s): s is Span => s !== undefined);
}

/** The first of these days, or `least` when none is before it: a long past has more bars than a call takes arguments. */
const firstOf = (days: readonly number[], least: number): number => days.reduce((a, b) => Math.min(a, b), least);

/** The first day a timeline can go back to with the finished work it holds (VAN-3051): the day the oldest bar began, or, while older work is still to be read, the first day it holds whole. */
export function pastEdge(data: RoadmapData): number {
  if (data.past) return dayNumber(data.past.from) + 1;
  return firstOf(barSpans(data).map((s) => s.start), dayNumber(data.today)) - 1;
}

/**
 * The first and last day on the scale, as day numbers: the recent past the
 * bars reach, to the furthest forecast or promise. A reader who went back
 * further names the day, `since`. It never opens on a day whose finished
 * work is not all here, which would draw busy days as empty ones.
 */
export function roadmapWindow(data: RoadmapData, since?: number): { start: number; end: number } {
  const today = dayNumber(data.today);
  const recent = today - TL.history;
  const spans = barSpans(data).filter((s) => s.kind !== 'done' || s.end > recent);
  const near = Math.max(today - TL.reach, firstOf(spans.map((s) => s.start), today - WEEK)) - 1;
  const wanted = Math.min(near, since ?? near);
  const start = data.past ? Math.max(wanted, Math.min(today - 1, pastEdge(data))) : wanted;
  const ends = data.items.flatMap((i) => (isOpen(i) ? [i.promised, i.planned?.end] : [])).concat(milestonesOf(data).flatMap((m) => [m.date, m.p85]));
  const end = Math.min(today + TL.reach, Math.max(today + TL.ahead, -firstOf(spans.map((s) => -s.end), 0), ...ends.filter((d): d is string => d !== undefined).map(dayNumber))) + 1;
  return { start, end };
}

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
  const shade = (s: { from: number; to: number }): { x: number; w: number } => ({ x: clamp(X(s.from)), w: Math.max(0, clamp(X(s.to)) - clamp(X(s.from))) });
  const at = new Map<string, { x: number; y: number; w: number }>();
  for (const lane of lanes) {
    const band = lane.load ? loadBand(lane.load, start, end) : undefined;
    const foot = band?.columns.length ? TL.loadHead + TL.load : 0;
    const words = lane.load ? { text: loadFacts(lane.load), over: lane.load.weeks.some((w) => w.over) } : undefined;
    const h = Math.max(TL.laneMin + (words ? T.small + R.gap : 0), lane.tracks * TL.row + 2 * TL.lanePad + foot);
    const inset = R.pad + TL.stripe + lane.depth * TL.indent;
    const room = TL.head - TL.stripe - lane.depth * TL.indent - R.gap * 2;
    const facts = laneFacts(lane);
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
      ...(words ? { load: { label: { x: inset, y: meterY + TL.meter + R.gap + T.small - 2, text: fit(words.text, T.small, 'regular', room) }, over: words.over } } : {}),
      ...(lane.total ? { meter: { x: inset, y: meterY, w: room, h: TL.meter, share: lane.done / lane.total } } : {}),
      ...(lane.plan ? { plan: shade(lane.plan) } : {}),
      ...(lane.band ? { band: shade(lane.band) } : {}),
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
      at.set(b.item.key, { x: a, y: by + TL.bar / 2, w });
    }
    if (band && foot) {
      const floor = y + h - R.nudge;
      const tall = (share: number): number => share * TL.load;
      marks.push({
        t: 'load',
        hue: lane.hue,
        x: x0,
        y: floor - TL.load,
        w: xEnd - x0,
        h: TL.load,
        weeks: band.columns.map((c) => {
          const [a, w] = [X(c.from) + 1, (c.to - c.from) * perDay - 2];
          return { x: a, w, top: tall(c.need), here: tall(c.here), over: c.over, ...(w >= TL.loadLabel && c.need > 0 ? { label: { x: a + w / 2, y: floor - tall(loadWordsAt(c, band.line, TL.loadHead / TL.load)) - R.nudge, text: c.text, anchor: 'middle' as const } } : {}) };
        }),
        ...(band.line !== undefined ? { line: floor - tall(band.line) } : {}),
      });
    }
    y += h + TL.laneGap;
  }
  for (const l of waitLines(lanes)) {
    const a = at.get(l.from.item.key)!;
    const b = at.get(l.to.item.key)!;
    marks.push({ t: 'wait', from: l.from.item.key, to: l.to.item.key, x1: a.x + a.w, y1: a.y, x2: b.x, y2: b.y, late: l.late });
  }
  const earlier = lanes.reduce((n, l) => n + l.earlier, 0);
  const undated = undatedOf(data);
  if (undated.length) {
    marks.push({ t: 'note', label: { x: R.pad, y: y + TL.row / 2 + T.small / 2, text: fit(`${undated.length} not dated yet: ${undated.map((i) => i.key).join(', ')}`, T.small, 'regular', xEnd - 2 * R.pad) }, tone: 'muted' });
    y += TL.row;
  }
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
  // Each milestone is a line across the lanes with its diamond and words on a row of its own below them.
  const shown = milestonesOf(data).filter((m) => m.date !== undefined && dayNumber(m.date) <= end);
  shown.forEach((m, k) => {
    const mx = X(dayNumber(m.date!) + 1);
    const my = bottom + k * TL.foot;
    const risk = m.atRisk && m.p85 ? `, at risk: 85% lands ${shortDay(m.p85)}` : '';
    marks.push({ t: 'milestone', x: mx, y: my + TL.diamond + R.nudge, size: TL.diamond, atRisk: m.atRisk, label: { x: mx - TL.diamond - R.gap, y: my + TL.diamond + R.gap, text: `${m.title}, ${shortDay(m.date!)}${risk}`, anchor: 'end' }, line: { y1: top, y2: my } });
  });
  const height = bottom + shown.length * TL.foot + R.pad;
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
