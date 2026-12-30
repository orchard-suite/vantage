/**
 * The fold (VAN-5052 point 4): one rule that turns a day of activity into
 * the chapters Today draws and the text form tells, so both tell the same
 * day. Conversations that follow one another within a few minutes chain
 * into one chapter; whatever came while the person talked joins it. The
 * stretch between two chapters of talk holds the mail and the work, and a
 * burst there folds into one group at its first time, with its count.
 * Teams messages sit beside the chapters, and fold by conversation: the
 * messages one way in one chat or thread, each soon after the last, are one
 * chat, as Today draws and counts them.
 * Pure: it reads no clock but the one it is given.
 */
import { CHAPTERED, minutes, type Activity } from './activity.ts';

/** The rule's numbers, in minutes and counts. A day that breaks them changes VAN-5052. */
export const FOLD = {
  /** The next conversation starts within this of the last one's end: one chain. */
  chainGap: 5,
  /** Each mail comes within this of the last one in its run. */
  mailGap: 20,
  /** A run of mail spans at most this. */
  mailSpan: 60,
  /** A run folds when it holds at least this many mails. */
  mailMin: 3,
  /** Each close comes within this of the last one in its run. */
  closeGap: 30,
  /** A run of closes folds when it holds at least this many. */
  closeMin: 2,
  /** Each Teams message comes within this of the last one its way in its conversation: one chat. */
  saidGap: 20,
} as const;

/** A run of one kind: folded into one row with its count, or a single row. */
export interface Group {
  readonly at: string;
  readonly end: string;
  readonly items: readonly Activity[];
  readonly folded: boolean;
}

/** A conversation, or a chain of them, with what came while it ran. */
export interface TalkChapter {
  readonly kind: 'talk';
  readonly at: string;
  readonly end: string;
  readonly talks: readonly Activity[];
  readonly during: readonly Activity[];
}

/** The mail and work between two chapters of talk. */
export interface GapChapter {
  readonly kind: 'gap';
  readonly at: string;
  readonly end: string;
  readonly in: readonly Group[];
  readonly out: readonly Group[];
  readonly closed: readonly Group[];
}

export type Chapter = TalkChapter | GapChapter;

export interface DayCounts {
  readonly in: number;
  /** Of those, the ones a person still waits on an answer to. */
  readonly owed: number;
  readonly out: number;
  /** Teams chats that came and that the person wrote, each a run of messages (`saidRuns`). */
  readonly saidIn: number;
  readonly saidOut: number;
  readonly talks: number;
  readonly talkMinutes: number;
  readonly closed: number;
  /** The asks that still wait, and those the person settled in the day. */
  readonly asked: number;
  readonly settled: number;
  /** The pieces of work the person's agents had in hand, and the runs of jobs. */
  readonly runs: number;
  readonly jobs: number;
  /** What was made for the person: journal stretches, job reports, showcases; and the pages they expected that did not come. */
  readonly made: number;
  readonly missed: number;
  /** The calls to a queue the person took, and the callers their queues still owe. */
  readonly took: number;
  readonly callsOwed: number;
}

export interface DayFold {
  readonly chapters: readonly Chapter[];
  /** The asks, the agents' runs, the calendar's entries, what was made, and the calls to queues, in time order: they sit on lanes of their own, never in a chapter. */
  readonly beside: readonly Activity[];
  readonly counts: DayCounts;
  /** The conversation that ended last before now: the transcript a person most likely came for. */
  readonly justEnded?: string;
}

const isTalk = (a: Activity): boolean => a.kind === 'meeting' || a.kind === 'call';
const endOf = (a: Activity): string => a.end ?? a.at;
const later = (a: string, b: string): string => (Date.parse(a) >= Date.parse(b) ? a : b);

/** Runs of one kind, in time order: each item within `gap` of the last, the run within `span` of its first. */
function runs(items: readonly Activity[], gap: number, span: number, min: number): Group[] {
  const out: Activity[][] = [];
  for (const a of items) {
    const run = out.at(-1);
    const last = run?.at(-1);
    if (run && last && minutes(last.at, a.at) <= gap && minutes(run[0]!.at, a.at) <= span) run.push(a);
    else out.push([a]);
  }
  return out.flatMap((r): Group[] => (r.length >= min ? [{ at: r[0]!.at, end: r.at(-1)!.at, items: r, folded: true }] : r.map((a) => ({ at: a.at, end: a.at, items: [a], folded: false }))));
}

/** The chains of conversation: each starts within `chainGap` of the end of the one before, or overlaps it. */
function chains(talks: readonly Activity[]): { at: string; end: string; talks: Activity[] }[] {
  const out: { at: string; end: string; talks: Activity[] }[] = [];
  for (const t of talks) {
    const c = out.at(-1);
    if (c && minutes(c.end, t.at) <= FOLD.chainGap) {
      c.talks.push(t);
      c.end = later(c.end, endOf(t));
    } else out.push({ at: t.at, end: endOf(t), talks: [t] });
  }
  return out;
}

function gapChapter(items: readonly Activity[]): GapChapter {
  const of = (k: Activity['kind']): Activity[] => items.filter((a) => a.kind === k);
  return {
    kind: 'gap',
    at: items[0]!.at,
    end: items.reduce((e, a) => later(e, a.at), items[0]!.at),
    in: runs(of('mail-in'), FOLD.mailGap, FOLD.mailSpan, FOLD.mailMin),
    out: runs(of('mail-out'), FOLD.mailGap, FOLD.mailSpan, FOLD.mailMin),
    closed: runs(of('closed'), FOLD.closeGap, Infinity, FOLD.closeMin),
  };
}

/** Teams messages as chats: the messages one way in one conversation, each within `saidGap` of the last, in time order. */
export function saidRuns(said: readonly Activity[]): Group[] {
  const open = new Map<string, Activity[]>();
  const out: Activity[][] = [];
  for (const a of [...said].sort((x, y) => Date.parse(x.at) - Date.parse(y.at))) {
    const k = `${a.kind}\n${a.conv ?? a.id}`;
    const run = open.get(k);
    if (run && minutes(run.at(-1)!.at, a.at) <= FOLD.saidGap) run.push(a);
    else {
      const next = [a];
      open.set(k, next);
      out.push(next);
    }
  }
  return out.map((r) => ({ at: r[0]!.at, end: r.at(-1)!.at, items: r, folded: r.length > 1 }));
}

/** A day of activity, in any order, as its chapters in time order. */
export function foldDay(activity: readonly Activity[], now: number): DayFold {
  const sorted = [...activity].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
  const told = sorted.filter((a) => CHAPTERED.includes(a.kind));
  const talks = told.filter(isTalk);
  const rest = told.filter((a) => !isTalk(a));
  const chained = chains(talks).map((c) => ({ ...c, during: [] as Activity[] }));
  // Each thing outside talk lands in the chain it came during, or in the stretch before the next chain.
  const gaps: Activity[][] = chained.map(() => []);
  const tail: Activity[] = [];
  for (const a of rest) {
    const t = Date.parse(a.at);
    const during = chained.find((c) => t >= Date.parse(c.at) && t < Date.parse(c.end));
    if (during) {
      during.during.push(a);
      continue;
    }
    const next = chained.findIndex((c) => Date.parse(c.at) > t);
    (next < 0 ? tail : gaps[next]!).push(a);
  }
  const chapters: Chapter[] = [];
  chained.forEach((c, i) => {
    if (gaps[i]!.length) chapters.push(gapChapter(gaps[i]!));
    chapters.push({ kind: 'talk', at: c.at, end: c.end, talks: c.talks, during: c.during });
  });
  if (tail.length) chapters.push(gapChapter(tail));
  const ended = talks.filter((t) => Date.parse(endOf(t)) <= now).sort((a, b) => Date.parse(endOf(b)) - Date.parse(endOf(a)))[0];
  const count = (k: Activity['kind']): number => activity.filter((a) => a.kind === k).length;
  return {
    chapters,
    beside: sorted.filter((a) => !CHAPTERED.includes(a.kind)),
    counts: { in: count('mail-in'), owed: activity.filter((a) => a.owed).length, out: count('mail-out'), saidIn: saidRuns(activity.filter((a) => a.kind === 'said-in')).length, saidOut: saidRuns(activity.filter((a) => a.kind === 'said-out')).length, talks: talks.length, talkMinutes: Math.round(talks.reduce((s, t) => s + Math.max(0, minutes(t.at, endOf(t))), 0)), closed: count('closed'), asked: activity.filter((a) => a.kind === 'asked' && !a.settled).length, settled: activity.filter((a) => a.kind === 'asked' && a.settled).length, runs: activity.filter((a) => a.kind === 'run' && !a.job).length, jobs: activity.filter((a) => a.kind === 'run' && a.job).length, made: activity.filter((a) => a.kind === 'made' && !a.missed && !a.due).length, missed: activity.filter((a) => a.missed).length, took: activity.filter((a) => a.phone?.how === 'took').length, callsOwed: activity.filter((a) => a.phone?.owed).length },
    ...(ended ? { justEnded: ended.id } : {}),
  };
}

/** The people who sent the most of a run of mail, most first, at most `n`, each with how many. */
export function topSenders(items: readonly Activity[], n = 3): [string, number][] {
  const by = new Map<string, number>();
  for (const a of items) for (const w of a.who.slice(0, 1)) by.set(w, (by.get(w) ?? 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
}
