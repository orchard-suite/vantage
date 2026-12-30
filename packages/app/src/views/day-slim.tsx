/**
 * Each lane of Your day drawn on one line, for a lane the person keeps
 * slim: every kind of mark the open lane has, on one track, where marks
 * that would cover each other share one with its count. What needs the
 * person is never folded away: it keeps its color and is drawn over the
 * rest. A press opens the same card the open lane's mark does.
 */
import type { CSSProperties, ReactNode } from 'react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { LaneName } from '../../../hub/src/day/lanes.ts';
import type { DayPulse } from '../../../hub/src/day/pulse-model.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { isTalk } from './day-plot.ts';
import { SHOW, calWord, plural, talkName } from './day-bits.tsx';
import { between, px, wide, type LaneIn } from './day-lane.ts';
import { freeOf } from './day-calendar.tsx';
import { pagesOf } from './day-made.tsx';
import { pulseBars, pulseStrip } from './day-pulse.tsx';

/** A slim lane's height, a mark on it, and the room a mark's count takes, in pixels. */
export const SLIM_H = 28;
const MARK = 16;
const HALF = MARK / 2;
const COUNT = 14;
/** The least a meeting is drawn at. */
const MEET_MIN = 18;

interface Dot {
  readonly items: Activity[];
  readonly x: number;
  readonly tone: string;
}

/** Marks in time order: one that would cover the last of its tone joins it, and any other steps past it. */
function dots(things: readonly { readonly a: Activity; readonly x: number; readonly tone: string }[], to = Infinity): Dot[] {
  const out: { items: Activity[]; x: number; tone: string }[] = [];
  const last = new Map<string, (typeof out)[number]>();
  let edge = -Infinity;
  for (const t of [...things].sort((p, q) => p.x - q.x)) {
    const same = last.get(t.tone);
    if (same && t.x < edge + HALF + 2) {
      same.items.push(t.a);
      edge = Math.max(edge, same.x + HALF + COUNT);
      continue;
    }
    const d = { items: [t.a], x: Math.max(HALF, t.x, edge + HALF + 2), tone: t.tone };
    out.push(d);
    last.set(t.tone, d);
    edge = d.x + HALF;
  }
  // What waits at now keeps its place: marks that would cover it move back before it.
  let right = to;
  for (const d of [...out].reverse()) {
    const room = HALF + (d.items.length > 1 ? COUNT : 0);
    if (d.x + room > right) d.x = Math.max(HALF, right - room);
    right = Math.min(right, d.x - HALF - 2);
  }
  return out;
}

const Track = ({ l, k, children }: { readonly l: LaneIn; readonly k: string; readonly children: ReactNode }) => (
  <div className={`rb-track rb-slim dk-${k}`} style={{ width: px(l.width), height: SLIM_H }}>
    {children}
  </div>
);

function drawn(all: readonly Dot[], l: LaneIn, id: string, icon: (d: Dot) => IconName | undefined, word: (d: Dot) => string): ReactNode[] {
  return all.map((d) => {
    const a = d.items[0]!;
    const n = d.items.length;
    const i = icon(d);
    return (
      <button key={a.id} type="button" className={`rb-sd ${d.tone}${i ? '' : ' bare'}`} style={{ left: px(d.x) }} {...l.mark(n === 1 ? a.id : `slim:${id}:${a.id}`, d.items, n === 1 ? `${word(d)}, ${l.clock(a.at)}` : `${n} ${word(d)}, ${between(d.items, l)}`)}>
        {i ? <Icon name={i} size={9} /> : null}
        {n > 1 ? <b>{n}</b> : null}
      </button>
    );
  });
}

/** Calendar: entries as a strip, meetings over them; meetings at one time are one bar with how many. */
export function calendarSlim({ cal, l }: { readonly cal: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const bars: { items: Activity[]; from: number; to: number }[] = [];
  for (const a of cal.filter(isTalk).sort((p, q) => Date.parse(p.at) - Date.parse(q.at))) {
    const from = l.x(l.min(a.at));
    const to = Math.max(from + MEET_MIN, l.x(l.min(a.end ?? a.at)) - 2);
    const last = bars.at(-1);
    if (last && from < last.to) {
      last.items.push(a);
      last.to = Math.max(last.to, to);
    } else bars.push({ items: [a], from, to });
  }
  return (
    <Track l={l} k="meeting">
      {cal.filter((a) => a.kind === 'entry').map((a) => {
        const left = l.x(l.min(a.at));
        const w = Math.max(6, l.x(l.min(a.end ?? a.at)) - left - 2);
        const show = SHOW[a.show ?? 'busy'];
        return (
          <button key={a.id} type="button" className={`rb-st s-${a.show ?? 'busy'}`} style={{ left: px(left), width: px(w) }} {...l.mark(a.id, [a], `${show}, ${a.title}`)}>
            <span>{w > 70 ? `${show} · ${a.title}` : ''}</span>
          </button>
        );
      })}
      {bars.map(({ items, from, to }) => {
        const a = items[0]!;
        const n = items.length;
        const words = n > 1 ? `${n} at once` : talkName(a);
        const later = l.nowAt !== undefined && l.min(a.at) > l.nowAt;
        return (
          <button key={a.id} type="button" className={`rb-sb1 dk-${a.kind}${later ? ' later' : ''}${n > 1 ? ' clash' : ''}`} style={{ left: px(from), width: px(to - from) }} {...l.mark(n === 1 ? a.id : `slim:cal:${a.id}`, items, n === 1 ? `${calWord(a)}: ${talkName(a)}, ${l.clock(a.at)}` : `${n} meetings at once, ${between(items, l)}`)}>
            {to - from > 44 ? <span>{words}</span> : n > 1 ? <b>{n}</b> : null}
          </button>
        );
      })}
    </Track>
  );
}

/** Comms: what came, what was sent, and what still waits on an answer, on one line. */
export function commsSlim({ all, l }: { readonly all: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const tone = (a: Activity): string => (a.owed ? 'c-owed' : a.kind === 'mail-out' || a.kind === 'said-out' ? 'c-out' : 'c-in');
  const say: Readonly<Record<string, string>> = { 'c-owed': 'not answered yet', 'c-out': 'sent', 'c-in': 'came in' };
  return (
    <Track l={l} k="mail-in">
      <i className="rb-mid" style={{ top: SLIM_H / 2 }} />
      {drawn(dots(all.map((a) => ({ a, x: l.x(l.min(a.at)), tone: tone(a) }))), l, 'comms', (d) => (d.tone === 'c-owed' ? 'mail' : undefined), (d) => (d.items.length === 1 ? `${d.items[0]!.who[0] ?? ''}: ${d.items[0]!.title}` : say[d.tone]!))}
    </Track>
  );
}

/** Calls: every call of the person's and of every queue they run, on one line; who is still owed a call stands out. */
export function callsSlim({ calls, l }: { readonly calls: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const tone = (a: Activity): string => (a.phone!.owed ? 'p-owed' : a.phone!.how === 'missed' ? 'p-miss' : a.phone!.how === 'took' ? 'p-took' : 'p-peer');
  const say: Readonly<Record<string, string>> = { 'p-owed': 'still owed a call', 'p-miss': 'missed, and owed no more', 'p-took': 'you took', 'p-peer': 'a teammate took' };
  const one = [...new Map(calls.map((a) => [a.id, a])).values()];
  return (
    <Track l={l} k="phone">
      <i className="rb-mid" style={{ top: SLIM_H / 2 }} />
      {drawn(dots(one.map((a) => ({ a, x: l.early(a.at) ? 0 : l.x(l.min(a.at)), tone: tone(a) }))), l, 'calls', (d) => (d.tone === 'p-peer' ? undefined : 'phone'), (d) => (d.items.length === 1 ? `${d.items[0]!.title}, ${say[d.tone]!}` : say[d.tone]!))}
    </Track>
  );
}

/** Work: what was settled and closed as checks, and one line to now for all that waits, with how many. */
export function workSlim({ asks, closes, l }: { readonly asks: readonly Activity[]; readonly closes: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const waits = asks.filter((a) => !a.settled).sort((p, q) => Date.parse(p.at) - Date.parse(q.at));
  const end = l.nowAt !== undefined ? l.x(l.nowAt) : l.width - HALF;
  const first = waits[0];
  const from = first ? (l.early(first.at) ? 0 : l.x(l.min(first.at))) : 0;
  const done = [...asks.filter((a) => a.settled).map((a) => ({ a, x: l.x(l.min(a.end ?? a.at)), tone: a.settled === 'declined' ? 'w-no' : 'w-ok' })), ...closes.map((a) => ({ a, x: l.x(l.min(a.at)), tone: a.byAgent ? 'w-bot' : 'w-ok' }))];
  const words = first ? `${waits.length} ${waits.length === 1 ? 'waits' : 'wait'}, oldest ${l.early(first.at) ? l.date(first.at) : l.clock(first.at)}` : '';
  const right = end + HALF + 4;
  return (
    <Track l={l} k="closed">
      {first ? (
        <button type="button" className="rb-sw1" style={{ left: px(from), width: px(end - from) }} {...l.mark(waits.length === 1 ? first.id : `slim:waits:${first.id}`, waits, words)}>
          <i />
          <span className="rb-end">
            <Icon name="inbox" size={10} />
          </span>
        </button>
      ) : null}
      {first ? (
        <span className="rb-lab" aria-hidden="true" style={right + wide(words) <= l.width ? { left: px(right), top: 6 } : { right: px(l.width - end + HALF + 4), top: 6 }}>
          <b className="t-acc">{waits.length} {waits.length === 1 ? 'waits' : 'wait'}</b>, oldest {l.early(first.at) ? l.date(first.at) : l.clock(first.at)}
        </span>
      ) : null}
      {drawn(dots(done, first ? end - HALF - 3 : Infinity), l, 'work', (d) => (d.tone === 'w-no' ? 'close' : d.tone === 'w-bot' ? 'bot' : 'check'), (d) => (d.items.length === 1 ? d.items[0]!.title : d.tone === 'w-bot' ? 'closed by your agents' : d.tone === 'w-no' ? 'declined' : 'settled or closed'))}
    </Track>
  );
}

/** Made for you: each page at its newest, filled until it is opened. */
export function madeSlim({ made, l }: { readonly made: readonly Activity[]; readonly l: LaneIn }): ReactNode {
  const tone = (a: Activity): string => (a.missed ? 'm-miss' : a.due ? 'm-due' : a.unread ? 'm-new' : 'm-read');
  const say: Readonly<Record<string, string>> = { 'm-miss': 'did not run', 'm-due': 'due', 'm-new': 'pages not opened yet', 'm-read': 'pages' };
  return (
    <Track l={l} k="made">
      {drawn(dots(pagesOf(made).map((p) => p.at(-1)!).map((a) => ({ a, x: l.x(l.min(a.at)), tone: tone(a) }))), l, 'made', (d) => (d.tone === 'm-due' ? 'clock' : d.tone === 'm-miss' ? 'close' : 'page'), (d) => (d.items.length === 1 ? d.items[0]!.title : say[d.tone]!))}
    </Track>
  );
}

/** Agents: how busy all of them were, minute by minute, and over it where one stopped, waits on the person, or finished. */
export function agentsSlim({ runs, pulse, l }: { readonly runs: readonly Activity[]; readonly pulse: DayPulse | undefined; readonly l: LaneIn }): ReactNode {
  const bars = pulseBars(pulse, l);
  const work = runs.filter((a) => !a.job || a.run === 'stopped');
  const now = l.nowAt !== undefined ? l.x(l.nowAt) : l.width - HALF;
  const tone = (a: Activity): string => (a.run === 'waiting' ? 'r-wait' : a.run === 'stopped' ? 'r-stop' : 'r-done');
  const say: Readonly<Record<string, string>> = { 'r-wait': 'wait on you', 'r-stop': 'stopped', 'r-done': 'finished' };
  return (
    <Track l={l} k="run">
      {bars.length ? pulseStrip({ bars, l, top: 11 }) : null}
      {drawn(dots(work.filter((a) => a.run !== 'working').map((a) => ({ a, x: a.run === 'waiting' ? now - HALF : l.x(l.min(a.end ?? a.at)), tone: tone(a) })), now), l, 'agents', (d) => (d.tone === 'r-wait' ? 'help' : d.tone === 'r-stop' ? 'close' : 'check'), (d) => (d.items.length === 1 ? `${d.items[0]!.title}: ${say[d.tone]!}` : say[d.tone]!))}
    </Track>
  );
}

/** A slim lane's name: what needs the person, or its count, beside it on the one line. */
export function SlimName({ icon, k, name, sub, open }: { readonly icon: IconName; readonly k: string; readonly name: string; readonly sub: ReactNode; readonly open: () => void }) {
  return (
    <button type="button" className={`rb-name rb-sn dk-${k}`} aria-expanded={false} aria-label={`Open ${name}`} title={`Open ${name}`} onClick={open} style={{ height: SLIM_H } as CSSProperties}>
      <Icon name="right" size={10} />
      <b>
        <Icon name={icon} size={13} />
        <span>{name}</span>
      </b>
      <span className="rb-n">{sub}</span>
    </button>
  );
}

/** What a slim lane says beside its name: the one count that needs the person, else how many there were. */
export function briefOf(lane: LaneName, all: readonly Activity[]): ReactNode {
  const n = (is: (a: Activity) => boolean): number => all.filter(is).length;
  const need = (count: number, words: string, tone: string): ReactNode => <b className={tone}>{`${count} ${words}`}</b>;
  if (lane === 'comms') return n((a) => a.owed === true) ? need(n((a) => a.owed === true), 'not answered', 't-acc') : all.length ? `${all.length} in and out` : 'none yet';
  if (lane === 'calls') return n((a) => a.phone!.owed === true) ? need(n((a) => a.phone!.owed === true), 'owed a call', 't-bad') : all.length ? plural(all.length, 'call') : 'no calls';
  if (lane === 'work') return n((a) => a.kind === 'asked' && !a.settled) ? need(n((a) => a.kind === 'asked' && !a.settled), 'wait', 't-acc') : all.length ? `${all.length} done` : 'none yet';
  if (n((a) => a.run === 'waiting')) return need(n((a) => a.run === 'waiting'), 'on you', 't-warn');
  if (n((a) => a.run === 'stopped')) return need(n((a) => a.run === 'stopped'), 'stopped', 't-bad');
  return n((a) => a.run === 'working') ? `${n((a) => a.run === 'working')} working` : all.length ? `${all.length} ran` : 'no work yet';
}

/** The calendar's one count: the hours still open, short enough for the one line. */
export function CalendarBrief({ cal, l }: { readonly cal: readonly Activity[]; readonly l: LaneIn }) {
  if (!cal.some(isTalk)) return <>no meetings</>;
  const free = Math.round(freeOf(cal, l.min).reduce((n, s) => n + s.to - s.from, 0));
  if (!free) return <>{plural(cal.filter(isTalk).length, 'meeting')}</>;
  return (
    <>
      <b>{[free >= 60 ? `${Math.floor(free / 60)}h` : '', free % 60 ? `${free % 60}m` : ''].filter(Boolean).join(' ')}</b> free
    </>
  );
}
