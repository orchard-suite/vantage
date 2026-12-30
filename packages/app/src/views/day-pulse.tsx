/**
 * The Agents lane's pulse (VANW-1378): one bar a minute, its height the
 * events made in it by the conversations no line of the lane shows, under
 * the lines. A folded hour has less than a bar's room for each minute, so
 * its minutes share a bar, as tall as the busiest of them. A press on a bar
 * opens a card that names the runs and conversations that worked in it
 * (`day-pop.tsx`). It is drawn again on new data only; nothing in it moves
 * by itself.
 */
import type { KeyboardEvent, ReactNode } from 'react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { DayPulse, PulseSource } from '../../../hub/src/day/pulse-model.ts';
import type { LaneIn } from './day-lane.ts';
import { plural } from './day-bits.tsx';

/** The strip's height, and the least width a bar takes, in pixels. */
export const PULSE_H = 14;
const BAR_W = 2;
/** The mark of a bar: its first minute and the minute after its last. */
const MARK = 'pulse:';

/** A bar: the minutes it covers, where it is drawn, its events, and what made them. */
export interface PulseBar {
  readonly from: number;
  readonly to: number;
  readonly x: number;
  readonly w: number;
  readonly events: number;
  readonly sources: readonly PulseSource[];
}

const iso = (minute: number): string => new Date(minute * 60_000).toISOString();

/** The day's bars on the ribbon's axis, in order. */
export function pulseBars(pulse: DayPulse | undefined, l: Pick<LaneIn, 'x' | 'min'>): PulseBar[] {
  const bars: { from: number; to: number; x: number; end: number; events: number; sources: Set<PulseSource> }[] = [];
  for (const [minute, events, from] of pulse?.bins ?? []) {
    const at = l.min(iso(minute));
    if (at < 0 || at >= 24 * 60) continue;
    const x = l.x(at);
    const end = l.x(at + 1);
    const made = from.map((i) => pulse!.sources[i]).filter((s): s is PulseSource => s !== undefined);
    const last = bars.at(-1);
    if (last && x < last.x + BAR_W) {
      last.to = minute + 1;
      last.end = Math.max(last.end, end);
      last.events = Math.max(last.events, events);
      for (const s of made) last.sources.add(s);
    } else bars.push({ from: minute, to: minute + 1, x, end, events, sources: new Set(made) });
  }
  return bars.map((b) => ({ from: b.from, to: b.to, x: b.x, w: Math.max(1, Math.min(b.end - b.x, BAR_W * 2) - 0.6), events: b.events, sources: [...b.sources] }));
}

/** The runs and conversations a bar names, as the card's rows. */
const rowsOf = (b: PulseBar): Activity[] =>
  b.sources.length
    ? b.sources.map((s) => ({ id: `${MARK}${b.from}:${s.id}`, kind: 'run', at: iso(b.from), end: iso(b.to), title: s.title, who: [], href: s.href }))
    : // A pulse too large to carry its names says counts alone; the day's next read names them.
      [{ id: `${MARK}${b.from}:`, kind: 'run', at: iso(b.from), end: iso(b.to), title: 'Your agents', who: [] }];

/** Whether a picked mark is a bar of the pulse, and which minutes it covers. */
export function pulseMark(id: string): { readonly from: number; readonly to: number } | undefined {
  const m = /^pulse:(\d+)-(\d+)$/.exec(id);
  return m ? { from: Number(m[1]), to: Number(m[2]) } : undefined;
}

/** What a bar says when pointed at or read aloud. */
function labelOf(b: PulseBar, clock: (at: string) => string): string {
  const when = b.to - b.from > 1 ? `${clock(iso(b.from))} to ${clock(iso(b.to))}` : clock(iso(b.from));
  return `${when}: ${plural(b.events, 'agent event')}${b.to - b.from > 1 ? ' in its busiest minute' : ''}, ${plural(b.sources.length, 'run or conversation', 'runs and conversations')}`;
}

/** Arrow keys move between bars; one bar at a time is in the tab order. */
function step(e: KeyboardEvent<SVGSVGElement>): void {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
  const all = [...e.currentTarget.querySelectorAll<SVGRectElement>('rect[data-mark]')];
  const at = all.indexOf(e.target as SVGRectElement);
  const to = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : Math.max(0, Math.min(all.length - 1, at + (e.key === 'ArrowLeft' ? -1 : 1)));
  const next = all[to];
  if (!next) return;
  e.preventDefault();
  for (const r of all) r.setAttribute('tabindex', r === next ? '0' : '-1');
  next.focus();
}

/** The strip of bars, each a mark the ribbon's card opens on. Called while the ribbon draws, as each lane is, so every bar has said what it opens before the card looks. */
export function pulseStrip({ bars, l, top }: { readonly bars: readonly PulseBar[]; readonly l: LaneIn; readonly top: number }): ReactNode {
  const max = Math.max(1, ...bars.map((b) => b.events));
  const lead = bars.length - 1;
  return (
    <svg className="rb-pulse" style={{ top }} width={l.width} height={PULSE_H} role="group" aria-label="How busy your other conversations were, minute by minute" onKeyDown={step}>
      {bars.map((b, i) => {
        const h = Math.max(2, Math.round((b.events / max) * (PULSE_H - 2)));
        const props = l.mark(`${MARK}${b.from}-${b.to}`, rowsOf(b), labelOf(b, l.clock));
        return <rect key={b.from} x={b.x} y={PULSE_H - h} width={b.w} height={h} rx={0.5} role="button" tabIndex={i === lead ? 0 : -1} {...props} />;
      })}
    </svg>
  );
}
