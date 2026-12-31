/**
 * The day on the Agents page (VAN-5044 point 5, VANW-1357, VANW-1365): every
 * run of one day on one line of the whole day in the estate's time zone, its
 * working hours lit and the rest dimmed. A lane is one run: a thin line
 * while its session was open, a bar for each item it held, and a mark for
 * each other act it made on an item (a note, a link, a move, a tick, a
 * file), so work reads apart from a session that only sat open. Every run
 * of the day has its lane: the sessions that claimed an item (VAN-3169),
 * then the runs no person started, the jobs, in a group of their own. Each lane
 * says how the run stands (working, waiting on its person, stopped,
 * finished) and the acts it takes there: steer and stop while it works,
 * resume or restart once it stopped. Today also says what comes next
 * (floor-next.ts).
 */
import { userWho, type Who } from '../auth/address.ts';
import { instantOf, wallOf } from '../day.ts';
import { endOf, type FloorRun } from '../floor/read.ts';
import type { RunMark, RunSpan } from '../floor/spans.ts';
import { agentShort, agentTitle, type AgentShown } from '../auth/agent-shown.ts';
import { repliesTo, runHref, runStatus, shortWhen } from '../floor/words.ts';
import { tookText } from '../tracking/took.ts';
import type { NextRead } from '../floor/next.ts';
import { dayNext, type DayNext } from './floor-next.ts';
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

/** One or more acts of a run at one place on its lane, in words. */
export interface DayMark {
  readonly at: number;
  readonly words: string;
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
  readonly agent: AgentShown;
  /** The person it acts for, by name: the face on its line. */
  readonly person: Who;
  /** How it stands, in a few words: "waits on you since 1:12 PM". */
  readonly status: string;
  /** How it stands in a word or two, for its one line: "working", "asks you", "waits on you", "done". */
  readonly tag: string;
  /** When its session was open that day, as shares of the day. */
  readonly life: { readonly from: number; readonly to: number };
  /** Its session opened before that day: the day it did. */
  readonly before?: string;
  readonly spans: readonly DaySpan[];
  /** Its acts on items that are not holds, each at its share of the day; acts close together are one mark. */
  readonly marks: readonly DayMark[];
  /** No person started it: the kind of run it is. */
  readonly job?: 'routine' | 'delegation';
  /** Steer and Stop are offered while it holds an item. */
  readonly claimed: boolean;
  readonly resume: boolean;
  readonly restart: Restart | null;
  /** What the reader does for it when it waits on them: answer its question, or write to it when it stopped with work in its hands and asked nothing. */
  readonly act?: 'answer' | 'reply';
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
  /** The sessions people opened. */
  readonly rows: readonly DayRow[];
  /** The runs no person started, apart from the sessions. */
  readonly jobs: readonly DayRow[];
  /** What comes next today; none on a day that is over, or with nothing in line. */
  readonly next?: DayNext;
}

const HOUR = 3_600_000;
/** The working hours the day opens on: 8 AM to 5 PM. */
export const WORK_HOURS = { from: 8, to: 17 } as const;
/** Acts of one run closer together than this draw as one mark. */
const MARK_GAP = 2 * 60_000;
/** The most acts one mark names; the rest are a count. */
const MARK_NAMED = 3;
const ORDER: Record<LaneState, number> = { waits: 0, working: 1, idle: 2, stopped: 3, finished: 4 };
const hourWords = (h: number): string => `${h % 12 || 12} ${h < 12 || h === 24 ? 'AM' : 'PM'}`;

/**
 * How a stopped run starts again: a run a person stopped resumes while it
 * beats; else its item goes back to the run's own agent, which the hub
 * records as a hand-back even when the item was handed to agents already,
 * and that agent's next run takes it up where this one stopped. None once
 * it was handed back (VANW-1410).
 */
export function restartOf(r: FloorRun): Restart | null {
  if (r.stop?.handedBack) return null;
  if (r.stop?.resumable) return { method: 'POST', url: `/api/v1/runs/${encodeURIComponent(r.id)}/resume`, body: {}, title: 'It picks the item up again' };
  if (!r.item) return null;
  return { method: 'PUT', url: '/api/v1/items', body: { item: r.item.key, delegate: r.agent.id }, title: `Hands ${r.item.key} back to ${agentShort(r.agent.shown)}; it starts on it again next time, where this one stopped` };
}

/** How a lane stands. A session open that holds no item is idle: it is at work on nothing, so it never counts as working. */
export const laneState = (r: FloorRun): LaneState => (r.state === 'working' ? (r.asks || r.waits ? 'waits' : r.claimed ? 'working' : 'idle') : r.state);

/** A run belongs on a day's line: it started before the day ended, and it works now or was heard since the day began. */
export const ranOn = (r: FloorRun, from: Date, to: Date): boolean => Date.parse(r.started) < to.getTime() && (r.state === 'working' || Date.parse(endOf(r)) >= from.getTime());

/** The first instant after the estate's day that starts at `day`. */
export const dayEnd = (day: Date): Date => instantOf(wallOf(day).getTime() + 24 * HOUR);

const TAGS: Record<Exclude<LaneState, 'waits'>, string> = { working: 'working', idle: 'idle', stopped: 'stopped', finished: 'done' };
const tagOf = (r: FloorRun, state: LaneState, reader: string): string => (state === 'waits' ? (r.asks?.owner === reader ? 'asks you' : (r.asks ? r.asks.owner : r.person.id) === reader ? 'waits on you' : 'waits') : state === 'stopped' && r.stop?.handedBack ? 'handed back' : TAGS[state]);

function statusOf(r: FloorRun, state: LaneState, reader: string, now: number): string {
  if (state === 'waits') return `${runStatus(r, reader).text} since ${shortWhen(r.waits ?? r.heard)}`;
  if (state === 'working') return `working ${tookText(Math.max(0, now - Date.parse(r.started)))}`;
  if (state === 'idle') return `open ${tookText(Math.max(0, now - Date.parse(r.started)))}, holds no item`;
  if (state === 'stopped') return `${runStatus(r, reader).text} ${shortWhen(r.stop?.at ?? r.heard)}${r.stop?.handedBack ? `, handed back ${shortWhen(r.stop.handedBack)}` : ''}`;
  return `finished ${shortWhen(endOf(r))}${r.next ? `; ${r.next.key} waits on ${r.next.who}` : ''}`;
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

/** A run's acts as marks, oldest first: acts inside one gap are one mark that names the first few. */
function marked(own: readonly RunMark[], share: (at: number) => number): DayMark[] {
  const out: { at: number; last: number; said: string[]; n: number }[] = [];
  for (const m of own) {
    const t = Date.parse(m.at);
    const said = `${m.key}: ${m.what.length > 90 ? `${m.what.slice(0, 89)}…` : m.what}`;
    const last = out[out.length - 1];
    if (last && t - last.last < MARK_GAP) {
      last.last = t;
      last.n++;
      if (last.said.length < MARK_NAMED) last.said.push(said);
    } else out.push({ at: t, last: t, said: [said], n: 1 });
  }
  return out.map((o) => ({ at: share(o.at), words: `${shortWhen(new Date(o.at).toISOString())}, ${o.said.join('; ')}${o.n > o.said.length ? `, and ${o.n - o.said.length} more` : ''}` }));
}

/** One day's runs on the whole day; the runs that need their person first, then those at work, idle, stopped, and finished, each by when it started. Every run of the day has a lane; the jobs have theirs apart. */
export function dayLine(runs: readonly FloorRun[], spans: readonly RunSpan[], marks: readonly RunMark[], programOf: (workspace: string) => string | null, reader: string, day: Date, now: number, ahead?: { readonly next: NextRead; readonly plan: (key: string) => string }): DayLine {
  const wall0 = wallOf(day).getTime();
  const t0 = day.getTime();
  const t1 = dayEnd(day).getTime();
  const share = (at: number): number => Math.round(Math.min(1, Math.max(0, (at - t0) / (t1 - t0))) * 10_000) / 10_000;
  const hours = Array.from({ length: 25 }, (_, h) => ({ at: share(instantOf(wall0 + h * HOUR).getTime()), label: hourWords(h), work: h >= WORK_HOURS.from && h <= WORK_HOURS.to }));
  const lanes = runs
    .filter((r) => ranOn(r, day, new Date(t1)))
    .map((r) => ({ r, state: laneState(r) }))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.r.started.localeCompare(b.r.started))
    .map(({ r, state }): DayRow => {
      // A run whose session closed on a question still waits, and its line ends where the session did.
      const live = r.state === 'working' && (r.live || r.claimed);
      const end = live ? Math.min(now, t1) : Date.parse(endOf(r));
      const own = spans.filter((s) => s.run === r.id);
      // A session's line is the item it is about; a job's is the job, whatever it touched.
      const title = r.job ? r.name : (r.item?.title ?? r.name);
      const status = statusOf(r, state, reader, now);
      const started = Date.parse(r.started);
      const act = r.asks ? (r.asks.owner === reader ? 'answer' : undefined) : repliesTo(r, reader) ? 'reply' : undefined;
      return {
        id: r.id,
        href: runHref(r.id),
        ...(r.item ? { key: r.item.key, itemHref: itemHref(r.item.workspace, r.item.key) } : {}),
        title,
        state,
        program: r.item ? programOf(r.item.workspace) : null,
        agent: r.agent.shown,
        person: userWho(r.person.id, r.person.name),
        status,
        tag: tagOf(r, state, reader),
        life: { from: share(started), to: share(end) },
        ...(started < t0 ? { before: shortWhen(r.started).replace(/, \d.*$/, '') } : {}),
        // An item it holds runs to now while it works; one a run left without a release ends when it was last heard.
        spans: joined(own.map((s) => ({ key: s.key, from: Date.parse(s.from), to: s.to ? Date.parse(s.to) : end, open: !s.to && live }))).map((s) => ({ ...s, from: share(s.from), to: share(s.to) })),
        marks: marked(marks.filter((m) => m.run === r.id), share),
        ...(r.job ? { job: r.job } : {}),
        claimed: r.claimed,
        resume: !!r.stop?.resumable,
        restart: state === 'stopped' ? restartOf(r) : null,
        ...(act ? { act } : {}),
        words: `${agentTitle(r.agent.shown, reader)} on ${r.item?.key ?? title}, ${shortWhen(r.started)} to ${live ? 'now' : shortWhen(endOf(r))}, ${status}`,
      };
    });
  const next = ahead && now >= t0 && now < t1 ? dayNext(ahead.next, { t1, share }, now, ahead.plan) : undefined;
  return { hours, work: { from: hours[WORK_HOURS.from]!.at, to: hours[WORK_HOURS.to]!.at }, now: now >= t0 && now < t1 ? share(now) : null, rows: lanes.filter((l) => !l.job), jobs: lanes.filter((l) => l.job), ...(next ? { next } : {}) };
}
