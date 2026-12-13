/**
 * The day on the Agents page (VAN-5044 point 5, VANW-1357, VANW-1365): every
 * run of one day on one line of the whole day in the estate's time zone, its
 * working hours lit and the rest dimmed. A lane is one run: a thin line
 * while its session was open, and a bar for each item it held, so work
 * reads apart from a session that only sat open. Each lane says how the run
 * stands (working, waiting on its person, stopped, finished) and the acts
 * it takes there: steer and stop while it works, resume or restart once it
 * stopped.
 */
import { instantOf, wallOf } from '../day.ts';
import type { FloorRun } from '../floor/read.ts';
import type { RunSpan } from '../floor/spans.ts';
import { agentName, runHref, runStatus, shortWhen } from '../floor/words.ts';
import { tookText } from '../tracking/took.ts';
import { itemHref } from './item-href.ts';

/** How a lane stands: working on an item, waiting on its person, open with no item in hand, stopped before it finished, or finished. */
export type LaneState = 'working' | 'waits' | 'idle' | 'stopped' | 'finished';

/** The act that starts a stopped run's work again: resume the run a person stopped, or hand its item back to the person's agents. */
export interface Restart {
  readonly method: 'POST' | 'PUT';
  readonly url: string;
  readonly body: Record<string, unknown>;
  readonly title: string;
}

/** One item a run held, as shares of the day. */
export interface DaySpan {
  readonly key: string;
  readonly from: number;
  readonly to: number;
  /** It still holds it. */
  readonly open: boolean;
}

export interface DayRow {
  /** The run. */
  readonly id: string;
  readonly href: string;
  readonly key?: string;
  readonly itemHref?: string;
  readonly title: string;
  readonly state: LaneState;
  /** The program its item is under, for grouping. */
  readonly program: string | null;
  readonly agent: string;
  /** The person it acts for, by name: the face on its line. */
  readonly person: string;
  /** How it stands, in a few words: "waits on you since 1:12 PM". */
  readonly status: string;
  /** How it stands in a word or two, for its one line: "working", "waits on you", "done". */
  readonly tag: string;
  /** When its session was open that day, as shares of the day. */
  readonly life: { readonly from: number; readonly to: number };
  /** Its session opened before that day: the day it did. */
  readonly before?: string;
  readonly spans: readonly DaySpan[];
  /** Steer and Stop are offered while it holds an item. */
  readonly claimed: boolean;
  readonly resume: boolean;
  readonly restart: Restart | null;
  /** The lane in words, for its title and a reader that cannot see it. */
  readonly words: string;
}

export interface DayLine {
  /** Each hour mark of the day, at its share, in the estate's words, and whether it is a working hour. */
  readonly hours: readonly { readonly at: number; readonly label: string; readonly work: boolean }[];
  /** The working hours, as shares of the day. */
  readonly work: { readonly from: number; readonly to: number };
  /** Now, as a share of the day; none on a day that is over. */
  readonly now: number | null;
  readonly rows: readonly DayRow[];
}

const HOUR = 3_600_000;
/** The working hours the day opens on: 8 AM to 5 PM. */
export const WORK_HOURS = { from: 8, to: 17 } as const;
/** The most lanes the day draws; the rest are on the agents' pages. */
export const DAY_ROWS = 60;

/** The longest a finished run that held no item may last and still be only a touch: a session that wrote a note or a link and closed. */
export const TOUCH = 5 * 60_000;

/** A run that did no work to draw: it finished, never held an item, and lasted less than a touch. It counts in the day, and takes no lane. */
export const onlyTouched = (r: FloorRun, spans: readonly RunSpan[]): boolean =>
  r.state === 'finished' && Date.parse(r.heard) - Date.parse(r.started) < TOUCH && !spans.some((s) => s.run === r.id);
const ORDER: Record<LaneState, number> = { waits: 0, working: 1, idle: 2, stopped: 3, finished: 4 };
const hourWords = (h: number): string => `${h % 12 || 12} ${h < 12 || h === 24 ? 'AM' : 'PM'}`;

/** How a stopped run starts again: a run a person stopped resumes while it beats; else its item goes back to its person's agents, and the next run takes it up where this one stopped. */
export function restartOf(r: FloorRun): Restart | null {
  if (r.stop?.resumable) return { method: 'POST', url: `/api/v1/runs/${encodeURIComponent(r.id)}/resume`, body: {}, title: 'It picks the item up again' };
  if (!r.item) return null;
  return { method: 'PUT', url: '/api/v1/items', body: { item: r.item.key, delegate: true }, title: 'The next agent run takes it up where this one stopped' };
}

/** How a lane stands. A session open that holds no item is idle: it is at work on nothing, so it never counts as working. */
export const laneState = (r: FloorRun): LaneState => (r.state === 'working' ? (r.asks || r.waits ? 'waits' : r.claimed ? 'working' : 'idle') : r.state);

/** A run belongs on a day's line: it started before the day ended, and it works now or was heard since the day began. */
export const ranOn = (r: FloorRun, from: Date, to: Date): boolean => Date.parse(r.started) < to.getTime() && (r.state === 'working' || Date.parse(r.heard) >= from.getTime());

/** The first instant after the estate's day that starts at `day`. */
export const dayEnd = (day: Date): Date => instantOf(wallOf(day).getTime() + 24 * HOUR);

const TAGS: Record<Exclude<LaneState, 'waits'>, string> = { working: 'working', idle: 'idle', stopped: 'stopped', finished: 'done' };
const tagOf = (r: FloorRun, state: LaneState, reader: string): string => (state === 'waits' ? ((r.asks ? r.asks.owner : r.person.id) === reader ? 'waits on you' : 'waits') : TAGS[state]);

function statusOf(r: FloorRun, state: LaneState, reader: string, now: number): string {
  if (state === 'waits') return `${runStatus(r, reader).text} since ${shortWhen(r.waits ?? r.heard)}`;
  if (state === 'working') return `working ${tookText(Math.max(0, now - Date.parse(r.started)))}`;
  if (state === 'idle') return `open ${tookText(Math.max(0, now - Date.parse(r.started)))}, holds no item`;
  if (state === 'stopped') return `${runStatus(r, reader).text} ${shortWhen(r.stop?.at ?? r.heard)}`;
  return `finished ${shortWhen(r.heard)}`;
}

/** The least gap between two holds of one item that draws as two bars; a release and a claim again inside it are one stretch of work. */
const REJOIN = 60_000;

/** A run's holds of each item, oldest first, with one that starts again as the last ends (a claim renewed, a hold taken back) joined to it. */
function joined(spans: readonly DaySpan[]): DaySpan[] {
  const out: DaySpan[] = [];
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const i = out.findLastIndex((o) => o.key === s.key);
    const last = i >= 0 ? out[i]! : undefined;
    if (last && s.from <= last.to + REJOIN) out[i] = { key: s.key, from: last.from, to: Math.max(last.to, s.to), open: last.open || s.open };
    else out.push(s);
  }
  return out;
}

/** One day's runs on the whole day; the runs that need their person first, then those at work, idle, stopped, and finished, each by when it started. */
export function dayLine(runs: readonly FloorRun[], spans: readonly RunSpan[], programOf: (workspace: string) => string | null, reader: string, day: Date, now: number): DayLine {
  const wall0 = wallOf(day).getTime();
  const t0 = day.getTime();
  const t1 = dayEnd(day).getTime();
  const share = (at: number): number => Math.round(Math.min(1, Math.max(0, (at - t0) / (t1 - t0))) * 10_000) / 10_000;
  const hours = Array.from({ length: 25 }, (_, h) => ({ at: share(instantOf(wall0 + h * HOUR).getTime()), label: hourWords(h), work: h >= WORK_HOURS.from && h <= WORK_HOURS.to }));
  const rows = runs
    .filter((r) => ranOn(r, day, new Date(t1)) && !onlyTouched(r, spans))
    .map((r) => ({ r, state: laneState(r) }))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.r.started.localeCompare(b.r.started))
    .slice(0, DAY_ROWS)
    .map(({ r, state }): DayRow => {
      const live = r.state === 'working';
      const end = live ? Math.min(now, t1) : Date.parse(r.heard);
      const own = spans.filter((s) => s.run === r.id);
      const title = r.item?.title ?? r.name;
      const status = statusOf(r, state, reader, now);
      const started = Date.parse(r.started);
      return {
        id: r.id,
        href: runHref(r.id),
        ...(r.item ? { key: r.item.key, itemHref: itemHref(r.item.workspace, r.item.key) } : {}),
        title,
        state,
        program: r.item ? programOf(r.item.workspace) : null,
        agent: agentName(r.agent),
        person: r.person.name,
        status,
        tag: tagOf(r, state, reader),
        life: { from: share(started), to: share(end) },
        ...(started < t0 ? { before: shortWhen(r.started).replace(/, \d.*$/, '') } : {}),
        // An item it holds runs to now while it works; one a run left without a release ends when it was last heard.
        spans: joined(own.map((s) => ({ key: s.key, from: Date.parse(s.from), to: s.to ? Date.parse(s.to) : end, open: !s.to && live }))).map((s) => ({ ...s, from: share(s.from), to: share(s.to) })),
        claimed: r.claimed,
        resume: !!r.stop?.resumable,
        restart: state === 'stopped' ? restartOf(r) : null,
        words: `${agentName(r.agent)} on ${r.item?.key ?? title}, ${shortWhen(r.started)} to ${live ? 'now' : shortWhen(r.heard)}, ${status}`,
      };
    });
  return { hours, work: { from: hours[WORK_HOURS.from]!.at, to: hours[WORK_HOURS.to]!.at }, now: now >= t0 && now < t1 ? share(now) : null, rows };
}
