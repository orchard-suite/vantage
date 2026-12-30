/**
 * The Schedule and Ranked looks as a picture, for an export (VAN-3166):
 * the same rows the page draws, placed once so an SVG and a PNG agree.
 * Schedule: each program's builder slots as lanes, every card placed from
 * now by its likely time in the program's lineup, with each lane's
 * likely and late end, its tray and its folded programs as lines under it.
 * Ranked: each program's open work as one list in its order, with rails
 * at the left from an item to what it waits on, red where it is ranked
 * ahead of it.
 */
import { RULES } from '../style.ts';
import { fit } from './common.ts';
import { HOUR, minutesText } from './run-lane.ts';
import { scheduleSpan, startingWords, timeText, type ScheduleCard, type ScheduleData } from './schedule.ts';
import type { Mark, RoadmapLayout, SpanKind } from './types.ts';

const R = RULES.roadmap;
const S = R.schedule;
const T = R.text;

type Box = RoadmapLayout['boxes'][number];

const kindOf = (c: ScheduleCard): SpanKind => (c.live ? 'building' : 'planned');
const waitsLine = (c: ScheduleCard): string => `waits on ${c.waitsOn.length ? c.waitsOn.join(', ') : 'nothing'} · frees ${c.frees}`;


/** One card's mark: its rank and title, what it waits on and frees, and at its foot its key, size, and time. */
function cardMark(c: ScheduleCard, hue: number, x: number, y: number, w: number): Mark {
  const inner = w - 2 * S.cardPad;
  const first = y + S.cardPad + T.body;
  return {
    t: 'card',
    key: c.key,
    ...(c.url ? { url: c.url } : {}),
    hue,
    kind: kindOf(c),
    blocked: false,
    opens: c.critical,
    lines: [
      { x: x + S.cardPad, y: first, text: fit(`#${c.rank} ${c.short ?? c.title}`, T.body, c.critical ? 'semibold' : 'medium', inner) },
      { x: x + S.cardPad, y: first + T.line, text: fit(`${waitsLine(c)}${c.live?.stuck ? ' · looks stuck' : ''}`, T.body, 'medium', inner) },
    ],
    id: { x: x + S.cardPad, y: y + S.card - S.cardPad, text: fit(`${c.key} · ${c.size ?? 'no size'} · ${timeText(c.time)}`, T.small, 'semibold', inner) },
    x,
    y,
    w,
    h: S.card,
  };
}

/** A line of words under a program: muted, or red when it warns. */
const line = (x: number, y: number, text: string, width: number, warn = false): Mark => ({ t: 'note', label: { x, y, text: fit(text, T.small, warn ? 'semibold' : 'regular', width) }, tone: warn ? 'late' : 'muted' });

export function layoutSchedule(d: ScheduleData, look: 'schedule' | 'ranked'): RoadmapLayout {
  return look === 'ranked' ? layoutRanked(d) : layoutLanes(d);
}

function layoutLanes(d: ScheduleData): RoadmapLayout {
  const open = d.programs.filter((p) => !p.folded);
  const folded = d.programs.filter((p) => p.folded);
  const span = scheduleSpan(open);
  const x0 = R.pad + S.head;
  const right = x0 + span * S.perMinute + S.cardMin;
  const marks: Mark[] = [];
  const boxes: Box[] = [];
  let y = R.pad;
  // The hours mark the axis over the first program's lanes, never through them, so no line crosses a word; now runs down every lane.
  const rules = (from: number, to: number, first: boolean): void => {
    const head = from - R.gap * 2;
    if (first) for (let m = HOUR; m <= span; m += HOUR) marks.push({ t: 'tick', x: x0 + m * S.perMinute, y1: head, y2: from, label: { x: x0 + m * S.perMinute + R.nudge, y: head - R.nudge, text: `+${m / HOUR} h` } });
    if (first) marks.push({ t: 'today', x: x0, y1: head, y2: to, label: { x: x0, y: head - R.nudge, text: 'now', anchor: 'middle' } });
    else marks.push({ t: 'tick', x: x0, y1: from, y2: to, label: { x: x0, y: from, text: '' } });
  };
  open.forEach((p, hue) => {
    // The program's name stays in the head column, left of the hours; its limit says itself on the slot it holds.
    marks.push({ t: 'note', label: { x: R.pad, y: y + S.axis - R.gap, text: fit(`${p.name} · ${p.open} open${p.cap === undefined ? '' : ` · runs ${p.cap} at once`}`, T.head, 'semibold', S.head - R.gap * 2) }, tone: 'muted' });
    y += S.axis + R.gap;
    const lanesFrom = y;
    for (const l of p.lanes) {
      const h = S.card + 2 * S.lanePad;
      const room = S.head - R.timeline.stripe - R.gap * 2;
      const who = l.builder?.live ? `${l.builder.name} at work` : l.starting ? startingWords(l.starting) : l.kind === 'free' ? `${l.held ? 'Held by the limit' : 'No builder now'}${l.done.length ? `, ${l.done.length} shipped today` : ''}` : 'No builder now';
      marks.push({
        t: 'outcome',
        ...(l.key ? { key: l.key } : {}),
        ...(l.url ? { url: l.url } : {}),
        hue,
        x: R.pad,
        y,
        w: right - R.pad,
        h,
        name: { x: R.pad + R.timeline.stripe, y: y + S.lanePad + T.head + R.gap, text: fit(l.title, T.head, 'semibold', room) },
        facts: { x: R.pad + R.timeline.stripe, y: y + S.lanePad + T.head + R.gap * 2 + T.small, text: fit(who, T.small, 'regular', room) },
      });
      if (l.kind === 'free') marks.push(line(x0 + S.cardPad, y + h / 2 + T.small / 2, l.held ? `Free slot. ${l.held}` : 'Free slot.', right - x0 - S.cardPad * 2, l.held !== undefined));
      let edge = x0;
      for (const k of l.cards) {
        const c = p.cards[k];
        if (!c) continue;
        const x = Math.max(x0 + c.start * S.perMinute, edge === x0 ? x0 : edge + S.cardGap);
        const w = Math.max(S.cardMin, (c.end - c.start) * S.perMinute - S.cardGap);
        marks.push(cardMark(c, hue, x, y + S.lanePad, w));
        boxes.push({ id: c.key, name: `${c.key} ${c.title}`, x, y: y + S.lanePad, w, h: S.card });
        edge = x + w;
      }
      if (l.cards.length) marks.push(line(Math.min(edge + S.cardGap, right - S.cardMin), y + h / 2 + T.small / 2, `likely end +${minutesText(l.likely)}, late +${minutesText(l.late)}`, S.cardMin));
      y += h + S.laneGap;
    }
    if (p.lanes.length) rules(lanesFrom, y - S.laneGap, hue === 0);
    for (const t of p.tray) {
      y += S.line;
      marks.push(line(R.pad, y, `Ready to hand out: ${t.key ?? 'mixed'} ${t.title} · ${t.open} open · likely ${minutesText(t.likely)}${t.first ? ` · first #${t.first.rank} ${t.first.key} ${t.first.title}` : ''}${t.blocks ? ` · ${t.blocks}` : ''}`, right - R.pad * 2, t.blocks !== undefined));
    }
    y += S.laneGap * 2;
  });
  for (const p of folded) {
    y += S.line;
    marks.push(line(R.pad, y, `${p.name} · ${p.open} open · nobody building${p.shipped.length ? ` · ${p.shipped.map((s) => s.key).slice(0, 3).join(', ')} shipped today` : ''}`, right - R.pad * 2));
  }
  if (!d.programs.length) {
    y += S.line;
    marks.push(line(R.pad, y, 'No program here has open work.', right - R.pad * 2));
  }
  y += S.line;
  marks.push(line(R.pad, y, d.times, right - R.pad * 2));
  return { look: 'schedule', width: right + R.pad, height: y + R.pad, marks, boxes };
}

function layoutRanked(d: ScheduleData): RoadmapLayout {
  const shown = d.programs.filter((p) => p.order.length);
  const width = R.pad * 2 + S.rail * (S.railsMax + 1) + R.timeline.chart;
  const marks: Mark[] = [];
  const boxes: Box[] = [];
  let y = R.pad;
  shown.forEach((p, hue) => {
    marks.push({ t: 'note', label: { x: R.pad, y: y + T.head + R.gap, text: fit(`${p.name} · ${p.open} open${p.more ? `, the first ${p.order.length} in order` : ''}`, T.head, 'semibold', width - R.pad * 2) }, tone: 'muted' });
    y += S.program;
    const rows = p.order.map((k) => p.cards[k]).filter((c): c is ScheduleCard => c !== undefined);
    const at = new Map(rows.map((c, i) => [c.key, y + i * (S.row + S.rowGap) + S.row / 2]));
    const rails: Mark[] = [];
    rows.forEach((c) => {
      for (const w of c.waitsOn) {
        const to = at.get(w);
        if (to === undefined || rails.length >= S.railsMax) continue;
        const x = R.pad + S.rail * (rails.length + 1);
        rails.push({ t: 'wait', from: w, to: c.key, x1: x, y1: to, x2: x, y2: at.get(c.key)!, late: to > at.get(c.key)! });
      }
    });
    const x = R.pad + S.rail * (rails.length + 1) + (rails.length ? R.gap : 0);
    const w = width - R.pad - x;
    for (const c of rows) {
      const inner = w - 2 * S.cardPad;
      const starts = c.live ? 'now' : c.start < 1 ? 'next' : `in ${minutesText(c.start)}`;
      const ahead = rails.some((r) => r.t === 'wait' && r.to === c.key && r.late);
      marks.push({
        t: 'span',
        key: c.key,
        ...(c.url ? { url: c.url } : {}),
        hue,
        kind: kindOf(c),
        blocked: ahead,
        opens: c.critical,
        label: { x: x + S.cardPad + (ahead ? R.outcomes.blockRoom : 0), y: y + S.row / 2 + T.small / 2, text: fit(`#${c.rank} ${c.key} ${c.short ?? c.title} · ${c.size ?? 'no size'} · ${timeText(c.time)} · before ${c.waitsOn.join(', ') || 'nothing'} · frees ${c.frees} · starts ${starts}`, T.small, c.critical ? 'semibold' : 'medium', inner - R.outcomes.blockRoom) },
        x,
        y,
        w,
        h: S.row,
      });
      boxes.push({ id: c.key, name: `${c.key} ${c.title}`, x, y, w, h: S.row });
      y += S.row + S.rowGap;
    }
    marks.push(...rails);
    if (rails.some((r) => r.t === 'wait' && r.late)) {
      y += S.line;
      marks.push(line(R.pad, y, 'A red rail: an item is ranked ahead of what it waits on.', width - R.pad * 2, true));
    }
    y += S.laneGap * 2;
  });
  if (!shown.length) {
    y += S.line;
    marks.push(line(R.pad, y, 'No program here has open work.', width - R.pad * 2));
  }
  return { look: 'ranked', width, height: y + R.pad, marks, boxes };
}
