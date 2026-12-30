/**
 * Your day's Agents lane: each piece of work a line named by its item, tall
 * with its busy minutes in it where an agent worked, thin where it was only
 * open, striped where it waits on the person (`kit/run-lane.tsx`, the one
 * drawer every page shares). What needs the person sits on top. Under the
 * lines, how busy the conversations on no item were, and every job that ran
 * as a tick on one strip, where only a failed one stands out and one that
 * made a page is pink.
 */
import type { KeyboardEvent, ReactNode } from 'react';
import { byState, runLane, type LaneMark, type LaneRun, type RunLaneLayout } from '@vantage/layout/run-lane';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { busyBySource, type DayPulse } from '../../../hub/src/day/pulse-model.ts';
import { Icon } from '../kit/icon.tsx';
import { RunLane } from '../kit/run-lane.tsx';
import { plural } from './day-bits.tsx';
import { between, px, type LaneIn } from './day-lane.ts';
import { PULSE_H, pulseBars, pulseStrip } from './day-pulse.tsx';

/** The jobs' strip under the lines, and the room between two ticks before they share one, in pixels. */
const JOBS_H = 21;
const TICK = 5;
/** A lane with nothing on it. */
const LEAST = 36;

export type Stand = NonNullable<Activity['run']>;
/** The counts beside the lane's name: how each says itself, in which color, and on which line. */
export const STANDS: readonly { readonly run: Stand; readonly word: (n: number) => string; readonly tone: string; readonly line: 0 | 1 }[] = [
  { run: 'working', word: (n) => `${n} working`, tone: 't-ok', line: 0 },
  { run: 'waiting', word: (n) => `${n} on you`, tone: 't-warn', line: 0 },
  { run: 'stopped', word: (n) => `${n} stopped`, tone: 't-bad', line: 1 },
  { run: 'finished', word: (n) => `${n} done`, tone: '', line: 1 },
];
/** The mark of a count: every piece that stands so. */
export const standMark = (id: string): Stand | undefined => STANDS.find((s) => id === `count:${s.run}`)?.run;

/** The lane's two lines under its name: how the day's work stands, each count a press away from its list. */
export function agentsSub(runs: readonly Activity[], l: LaneIn): ReactNode {
  const pieces = runs.filter((a) => !a.job);
  const jobs = runs.length - pieces.length;
  const line = (k: 0 | 1): ReactNode[] =>
    STANDS.filter((s) => s.line === k).flatMap((s, i, all) => {
      const of = pieces.filter((a) => a.run === s.run);
      if (!of.length) return [];
      const before = all.slice(0, i).some((o) => pieces.some((a) => a.run === o.run));
      return [
        before ? ' · ' : '',
        <button key={s.run} type="button" className={`rb-cnt ${s.tone}`} {...l.mark(`count:${s.run}`, of, `${s.word(of.length)}: show ${of.length === 1 ? 'it' : 'them'}`, 'loose')}>
          {s.word(of.length)}
        </button>,
      ];
    });
  if (!pieces.length) return jobs ? `${plural(jobs, 'job')} ran` : 'no work yet';
  return [line(0), line(1)].filter((x) => x.length).map((x, i) => <span key={i}>{x}</span>);
}

/** The runs a piece holds, as the pulse names them. */
const sourcesOf = (a: Activity): string[] => (a.piece?.runs ?? [a.id.replace(/^run:/, '')]).map((id) => `run:${id}`);

type Busy = ReturnType<typeof busyBySource>;

/** The minutes an agent worked on a piece, every run of it together, oldest first. */
export function busyOf(a: Activity, busy: Busy): [minute: number, events: number][] {
  const at = new Map<number, number>();
  for (const s of sourcesOf(a)) for (const [m, n] of busy.get(s) ?? []) at.set(m, (at.get(m) ?? 0) + n);
  return [...at].sort((p, q) => p[0] - q[0]);
}

/** A piece of work as the one lane draws it, with its busy minutes when the day counted them. */
function laneRunOf(a: Activity, busy: Busy | undefined): LaneRun {
  return { ...a.piece, id: a.id, title: a.title, ...(a.key ? { key: a.key } : {}), ...(a.href ? { href: a.href } : {}), state: a.run ?? 'finished', start: a.at, end: a.end ?? a.at, ...(busy ? { busy: busyOf(a, busy) } : {}) };
}

/** The day's pieces placed on the one lane, on the day's own axis, each with its busy minutes. */
export function piecesOn(runs: readonly Activity[], pulse: DayPulse | undefined, l: Pick<LaneIn, 'x' | 'min' | 'width'>): RunLaneLayout {
  const busy = pulse?.bins.length ? busyBySource(pulse) : undefined;
  return runLane(runs.filter((a) => !a.job).map((a) => laneRunOf(a, busy)), (at) => l.x(l.min(at)), undefined, l.width);
}

/** The pulse of what no line on the lane shows: conversations on no item, and the work past the last row. */
export function restOfPulse(pulse: DayPulse | undefined, runs: readonly Activity[], lane: RunLaneLayout): DayPulse | undefined {
  if (!pulse) return undefined;
  const drawn = new Set(lane.marks.map((m) => m.run.id));
  const told = new Set(runs.filter((a) => a.job || drawn.has(a.id)).flatMap((a) => (a.job ? [a.id.replace(/^job:/, 'run:')] : sourcesOf(a))));
  const keep = pulse.sources.map((s) => !told.has(s.id));
  return {
    sources: pulse.sources,
    bins: pulse.bins.flatMap(([minute, , from, counts]) => {
      const left = from.flatMap((s, k) => (keep[s] ? [[s, counts[k] ?? 0] as const] : []));
      const n = left.reduce((sum, [, c]) => sum + c, 0);
      return n ? [[minute, n, left.map(([s]) => s), left.map(([, c]) => c)] as const] : [];
    }),
  };
}

/** Gives a line the drawer made the props a mark hands a button: its attributes, and its handlers, each called with the line as its target. */
function bindMark(el: HTMLElement, props: Record<string, unknown>): void {
  for (const [name, v] of Object.entries(props)) {
    if (typeof v === 'function') el.addEventListener(name.slice(2).toLowerCase(), () => (v as (e: { currentTarget: HTMLElement }) => void)({ currentTarget: el }));
    else if (v !== undefined && v !== null) el.setAttribute(name, String(v));
  }
}

/** Arrow keys move along the strip of jobs; one tick at a time is in the tab order. */
function step(e: KeyboardEvent<HTMLElement>): void {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-mark]')];
  const next = all[all.indexOf(e.target as HTMLElement) + (e.key === 'ArrowLeft' ? -1 : 1)];
  if (!next) return;
  e.preventDefault();
  for (const b of all) b.tabIndex = b === next ? 0 : -1;
  next.focus();
}

/** Every job that ran, as ticks on one strip; a failed one is a mark of its own, one that made a page is pink. */
function jobsStrip(jobs: readonly Activity[], made: ReadonlySet<string>, top: number, l: LaneIn): ReactNode {
  const ticks: { items: Activity[]; x: number; bad: boolean; made: boolean }[] = [];
  for (const a of [...jobs].sort((p, q) => Date.parse(p.at) - Date.parse(q.at))) {
    const x = l.x(l.min(a.at));
    const bad = a.run === 'stopped';
    const pink = made.has(a.id);
    const last = ticks.at(-1);
    if (last && last.bad === bad && last.made === pink && x - last.x < (bad ? 15 : TICK)) last.items.push(a);
    else ticks.push({ items: [a], x, bad, made: pink });
  }
  return (
    <div className="rb-jobs" role="group" aria-label="Jobs that ran" style={{ top, height: JOBS_H }} onKeyDown={step}>
      <i className="rb-jl" aria-hidden="true" style={{ width: px(l.nowAt !== undefined ? l.x(l.nowAt) : l.width) }} />
      {ticks.map(({ items, x, bad, made: pink }, i) => {
        const a = items[0]!;
        const how = bad ? 'did not finish' : a.run === 'working' ? 'is running' : a.run === 'waiting' ? 'waits on you' : pink ? 'made a page' : 'ran';
        return (
          <button key={a.id} type="button" tabIndex={i === ticks.length - 1 ? 0 : -1} className={`rb-jt${bad ? ' bad' : pink ? ' made' : ''}`} style={{ left: px(Math.max(bad ? 7 : 0, x)) }} {...l.mark(items.length === 1 ? a.id : `jobs:${a.id}`, items, items.length === 1 ? `${a.title} ${how}, ${l.clock(a.at)}` : `${items.length} jobs ${bad ? 'did not finish' : 'ran'}, ${between(items, l)}`)}>
            {bad ? <Icon name="close" size={9} /> : null}
          </button>
        );
      })}
    </div>
  );
}

/** The Agents lane: the pieces of work, how busy the rest was (VANW-1378), and the jobs. */
export function agentsLane({ runs, made, pulse, l }: { readonly runs: readonly Activity[]; readonly made: readonly Activity[]; readonly pulse: DayPulse | undefined; readonly l: LaneIn }): ReactNode {
  const lane = piecesOn(runs, pulse, l);
  const bars = pulseBars(restOfPulse(pulse, runs, lane), l);
  const jobs = runs.filter((a) => a.job);
  const byId = new Map(runs.map((a) => [a.id, a]));
  // Each line says what it opens now, while the ribbon is drawn, so the card it opens knows it.
  const props = new Map(lane.marks.map((m) => [m.run.id, l.mark(m.run.id, [byId.get(m.run.id)!], m.label)]));
  const bind = (el: HTMLElement, m: LaneMark): void => bindMark(el, props.get(m.run.id) ?? {});
  const lines = lane.marks.length ? lane.height : 4;
  const barsH = bars.length ? PULSE_H + 1 : 0;
  // A job's page carries its run's id: that tick made something.
  const pages = new Set(made.map((a) => a.id.replace(/^delivery:/, 'job:')));
  return (
    <div className="rb-track rb-runs" style={{ width: px(l.width), height: Math.max(LEAST, lines + barsH + (jobs.length ? JOBS_H : 0)) }}>
      {lane.marks.length ? <RunLane lane={lane} width={l.width} bind={bind} yours /> : null}
      {bars.length ? pulseStrip({ bars, l, top: lines - 1 }) : null}
      {jobs.length ? jobsStrip(jobs, pages, lines + barsH, l) : null}
    </div>
  );
}

/** What needs the person first, then what works, then what ended: the order a list of work is read in. */
export const byStand = (p: Activity, q: Activity): number => byState(p.run ?? 'finished', q.run ?? 'finished') || Date.parse(q.at) - Date.parse(p.at);
