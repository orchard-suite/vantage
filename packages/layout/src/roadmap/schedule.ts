/**
 * What a roadmap's Builders, Initiatives, and Ranked looks draw (VAN-3166, VAN-3180): each
 * program's builder slots and the cards each runs next, in the program's
 * one order (VAN-3164, VAN-5055), laid out in agent time from now; what
 * each lane shipped today; the lines no builder carries; and every gate
 * that waits on the reader. The hub fills it; the looks only place it.
 * Times are minutes of agent time from the size forecasts (VAN-3058).
 */
import type { LaneRun } from './run-lane.ts';
import type { StateClass } from '@vantage/model';

/** A builder looks stuck when it has been quiet this many minutes and is past its size (VAN-3166). */
export const STUCK_QUIET = 30;
/** A card says how long its builder was quiet only past this many minutes. */
export const QUIET_SHOWN = 10;
/** Minutes in an hour. */
export const HOUR = 60;
/** The least hours a schedule's scale shows. */
export const SCHEDULE_HOURS = 3;
/** The minutes a scale runs past the latest late end, so its band never meets the edge. */
const SPAN_ROOM = 30;

/** How long a card's size takes, in minutes: likely is the median, late the 85th percentile. */
export interface ScheduleTime {
  readonly likely: number;
  readonly late: number;
  /** Where it comes from: agent time measured on enough runs, clock time only, or nothing measured. */
  readonly from: 'agent' | 'clock' | 'none';
}

/** A builder at work on a card now. */
export interface ScheduleLive {
  /** When it took the card. */
  readonly since: string;
  /** When the hub last heard from it. */
  readonly heard: string;
  /** Minutes since it was heard from. */
  readonly quiet: number;
  /** Quiet over half an hour and past its size's likely time. */
  readonly stuck: boolean;
  /** Its turn ended and it waits for its person to write. */
  readonly waits?: boolean;
}

/**
 * Where a start stands before its builder takes the item: opening on its
 * machine, in line behind a full limit, waiting for its machine to wake,
 * asked for by someone who may not start builders there and so waiting for
 * a yes, or failed, with why. It is gone once a builder holds the item.
 */
export type Starting =
  | { readonly step: 'opening'; /** The machine it opens on, once one is known. */ readonly on?: string; /** Why its builder's last turn stopped, in a sentence, when it starts again. */ readonly again?: string }
  | { readonly step: 'line'; /** The limit that is full: builders at once, or spend. */ readonly why: 'builders' | 'spend'; /** Its place in that line, from 1. */ readonly place: number }
  | { readonly step: 'locked' }
  | { readonly step: 'asked'; /** Whoever may say yes, by name: "Ada", or "Ada or 2 others". */ readonly who: string }
  | { readonly step: 'asleep'; readonly on: string }
  | { readonly step: 'failed'; readonly why: string };

const PLACES = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

/** What a start says of itself, in the same words on every page. */
export function startingWords(s: Starting): string {
  if (s.step === 'opening') return `${s.again ? 'Restarting' : 'Starting'}${s.on ? ` on ${s.on}` : ''}${s.again ? `. ${s.again.replace(/[.\s]+$/, '')}` : ''}`;
  if (s.step === 'asleep') return `Starts when ${s.on} is awake`;
  if (s.step === 'locked') return 'Starts when its check ends';
  if (s.step === 'asked') return `Waits for a yes from ${s.who}`;
  if (s.step === 'failed') return `Could not start: ${s.why}`;
  return `Starts when ${s.why === 'spend' ? 'spend allows' : 'a builder is free'}, ${PLACES[s.place - 1] ?? `number ${s.place}`} in line`;
}

/** One open item as a card on the schedule and a row in Ranked. */
export interface ScheduleCard {
  readonly key: string;
  readonly title: string;
  readonly short?: string;
  readonly url?: string;
  /** Its kind, by address: a Work tab's Ranked shows only its own kind's cards (VAN-3168). */
  readonly kind?: string;
  /** Its place in the program's lineup, from 1. */
  readonly rank: number;
  readonly size?: string;
  readonly time: ScheduleTime;
  readonly state: string;
  readonly stateText: string;
  readonly class: StateClass;
  readonly horizon?: string;
  /** The initiative it runs in: its initiative, none for work under no initiative. */
  readonly stream?: string;
  /** Its epic, by key, where another program holds the epic or its parts (VAN-3211): it runs in no initiative here, and it is in an epic. */
  readonly under?: string;
  /** The open items it waits on, by key. */
  readonly waitsOn: readonly string[];
  /** How many open items wait on it. */
  readonly frees: number;
  /** It sets the finish of a milestone the program works toward. */
  readonly critical: boolean;
  /** Minutes from now it likely starts, likely ends, and ends at the latest. */
  readonly start: number;
  readonly end: number;
  readonly lateEnd: number;
  /** What a label would only say in a pill, as plain words: paused, asks a question. */
  readonly says?: readonly string[];
  /** The lane that carries it. */
  readonly lane?: string;
  readonly live?: ScheduleLive;
  /** A person or a run holds it, with no builder at work on it here. */
  readonly held?: true;
  /** It was started, and no builder holds it yet. */
  readonly starting?: Starting;
  /** The sprint it is planned in, by key: its own plan, or the plan of the item it is a part of (VAN-3131). */
  readonly plan?: string;
}

/** One item a lane or a program finished today, and the release that carries it. */
export interface ScheduleShipped {
  readonly key: string;
  readonly title: string;
  readonly url?: string;
  readonly release?: string;
}

/** The builder that holds a lane. */
export interface ScheduleBuilder {
  readonly run: string;
  readonly name: string;
  readonly heard: string;
  readonly live: boolean;
}

/**
 * One builder slot (VAN-3172 point 1): work a person started (`started`, a
 * go's group: a running plan's, or one conversation's starts), a walk-in,
 * or a free slot. A walk-in is a session's own claim, counted against its
 * walk-in limit, never the cap.
 */
export interface ScheduleLane {
  readonly id: string;
  readonly kind: 'started' | 'walk-in' | 'free';
  /** The plan or first item of the started work it runs, by key; none where its builder runs no started work. */
  readonly key?: string;
  readonly title: string;
  readonly url?: string;
  readonly builder?: ScheduleBuilder;
  /** Its builder is on its way: it counts as one, and has no run yet. */
  readonly starting?: Extract<Starting, { step: 'opening' }>;
  /** Its cards, by key, in the order they run. */
  readonly cards: readonly string[];
  /** What it shipped today. */
  readonly done: readonly ScheduleShipped[];
  /** Its builder's run today, on the one lane of runs (VAN-5059 point 8). */
  readonly today?: readonly LaneRun[];
  /** Minutes from now its cards likely end, and end at the latest. */
  readonly likely: number;
  readonly late: number;
  /** A free slot the program's limit holds, in words. */
  readonly held?: string;
  /** The started work's group, by id. */
  readonly group?: string;
}

/** A line no builder carries: an initiative of the program waiting in its tray. */
export interface ScheduleLine {
  /** Its initiative; none for work under no initiative. */
  readonly key?: string;
  readonly title: string;
  readonly url?: string;
  readonly horizon?: string;
  readonly open: number;
  /** On the line of work under no initiative here: how many of its items another program's epic holds. */
  readonly across?: number;
  /** Minutes its open items likely take, one after another. */
  readonly likely: number;
  readonly atRest: number;
  readonly first?: { readonly key: string; readonly title: string; readonly rank: number; readonly url?: string };
  /** What keeps it from starting, when its first item cannot. */
  readonly blocks?: string;
  /** The most open items one of its items frees at once. */
  readonly frees: number;
}

/** A part an initiative shipped, and the day it shipped. */
export interface ScheduleShippedPart {
  readonly key: string;
  readonly title: string;
  readonly url?: string;
  /** When it shipped, as an instant. */
  readonly at: string;
}

/**
 * One initiative (VAN-3180): an initiative's top item, what it shipped, and the
 * started work that carries it. Its open parts are the program's cards whose
 * initiative it is, in the order initiatives.ts reads them.
 */
export interface ScheduleStream {
  readonly key: string;
  readonly title: string;
  readonly short?: string;
  readonly url?: string;
  readonly horizon?: string;
  /** The open plans that hold its open work, running first (VAN-3211): what puts it in Now or Next. */
  readonly plans?: readonly { readonly key: string; readonly title: string; readonly state: 'draft' | 'running' }[];
  /** How many of its parts are open, counted past the cards the answer draws. */
  readonly open: number;
  /** How many of its parts shipped. */
  readonly shipped: number;
  /** Its newest shipped parts, newest first. */
  readonly recent: readonly ScheduleShippedPart[];
  /** The started work that carries it, when some does: its plan, or its first item. */
  readonly startedBy?: { readonly key: string; readonly title: string; readonly url?: string };
  /** A person or a run holds the initiative itself. */
  readonly held?: true;
  /** The initiative itself was started. */
  readonly started?: true;
}

/** One program, or a space that serves none. */
export interface ScheduleProgram {
  readonly id: string;
  readonly name: string;
  readonly url?: string;
  readonly open: number;
  /** How many builders may run at once, when its limit says. */
  readonly cap?: number;
  /** Why the limit holds, in words. */
  readonly why?: string;
  /** What ends the limit, when it names one (VAN-3173). */
  readonly until?: { readonly key: string; readonly title: string; readonly url: string };
  /** How many walk-ins may run at once, when its steering says (VAN-3172). */
  readonly walkins?: number;
  readonly lanes: readonly ScheduleLane[];
  readonly tray: readonly ScheduleLine[];
  /** Its initiatives, in the order their first open part stands (VAN-3180). */
  readonly streams: readonly ScheduleStream[];
  /** What it finished today that no lane carried. */
  readonly shipped: readonly ScheduleShipped[];
  /** Today's runs that shipped its work and hold no lane, on the one lane of runs (VAN-5059 point 8). */
  readonly today?: readonly LaneRun[];
  /** No builder works it: it folds to one row. */
  readonly folded: boolean;
  /** Its open items in its lineup, by key. */
  readonly order: readonly string[];
  readonly cards: Readonly<Record<string, ScheduleCard>>;
  /** What its cards wait on that is no card here (a top item, a record, another space's item), by key, with its title, where the reader may see it. */
  readonly names?: Readonly<Record<string, { readonly title: string; readonly url?: string }>>;
  /** Open items past what the answer holds. */
  readonly more: number;
  /** Whether the reader may steer it: place, move an item, and hand a line out. */
  readonly steer: boolean;
  /** The reader steers it and may not start builders in it: whose yes a start waits for. */
  readonly asks?: string;
}

/** What the reader does on one gate. */
export type ScheduleAct = 'answer' | 'review' | 'approve' | 'rule' | 'apply' | 'start' | 'nudge';

/** One thing that waits on the reader, or a builder that looks stuck. */
export interface ScheduleMove {
  readonly act: ScheduleAct;
  readonly key: string;
  readonly title: string;
  readonly url?: string;
  /** What it waits on, in words. */
  readonly says: string;
  /** For a nudge, the run it steers. */
  readonly run?: string;
}

export interface ScheduleData {
  /** When the hub answered. */
  readonly now: string;
  readonly programs: readonly ScheduleProgram[];
  readonly moves: readonly ScheduleMove[];
  /** How each size's time was measured, in one line. */
  readonly times: string;
}

/** Minutes as a person reads them: 45 m, 2 h 05 m. */
export function minutesText(m: number): string {
  const n = Math.max(0, Math.round(m));
  if (n < HOUR) return `${n} m`;
  const h = Math.floor(n / HOUR);
  const r = n % HOUR;
  return r ? `${h} h ${String(r).padStart(2, '0')} m` : `${h} h`;
}

/** A card's time as its face says it: "45 m to 1 h 12 m", with a star where only clock time bounds it. */
export function timeText(t: ScheduleTime): string {
  if (t.from === 'none') return `no time measured, drawn at ${minutesText(t.likely)}`;
  return `${minutesText(t.likely)} to ${minutesText(t.late)}${t.from === 'clock' ? '*' : ''}`;
}

/** A schedule's scale in minutes from now: past the latest any lane may end, in whole hours, and never under the least. */
export function scheduleSpan(programs: readonly ScheduleProgram[]): number {
  const late = Math.max(0, ...programs.flatMap((p) => p.lanes.map((l) => l.late)));
  return Math.max(SCHEDULE_HOURS * HOUR, Math.ceil((late + SPAN_ROOM) / HOUR) * HOUR);
}

/** Whether a builder holds the lane, or is on its way to it. */
export const manned = (l: Pick<ScheduleLane, 'builder' | 'starting'>): boolean => l.builder !== undefined || l.starting !== undefined;

/** The builders at work or on their way in the programs shown (one program, or every one), each counted once, and how many look stuck. */
export function builderCount(d: ScheduleData, program?: string): { readonly working: number; readonly stuck: number } {
  const shown = d.programs.filter((p) => !program || p.id === program);
  const runs = new Set(shown.flatMap((p) => p.lanes.flatMap((l) => (l.builder?.live ? [l.builder.run] : l.starting ? [l.id] : []))));
  const stuck = new Set(shown.flatMap((p) => Object.values(p.cards).filter((c) => c.live?.stuck).map((c) => c.key)));
  return { working: runs.size, stuck: stuck.size };
}
