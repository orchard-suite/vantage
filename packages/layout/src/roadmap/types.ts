/**
 * What a roadmap view draws (VAN-3036): a kind's items as the hub answers
 * them for one reader, and the marks each look places. The hub fills the
 * data; the layout places marks; the renderer colors them. Nothing here is
 * read from a document, because a roadmap holds no item.
 */
import type { RoadmapLook, StateClass } from '@vantage/model';
import type { ScheduleData } from './schedule.ts';
import type { Rect } from '../geometry.ts';

/** One part of an item, as the item's card lists it when opened. */
export interface RoadmapPart {
  readonly key: string;
  readonly title: string;
  readonly class: StateClass;
  readonly stateText: string;
  /** Its item page. */
  readonly url?: string;
}

/** What the hub knows of an open or finished item (VAN-3071), as a timeline shows it. */
export type ItemFact = 'stale' | 'quiet' | 'blocked' | 'unproven';

/** A hole in an item's plan (VAN-3126): an initiative with no parts, open work with no day at all, or a wait on work nobody holds. */
export type ItemGap = 'no-parts' | 'undated' | 'wait-unheld';

/** A hole in a whole plan (VAN-3126): a milestone its path passes, a decision that owes work no roadmap holds, a program gone quiet, or a goal no work moves. */
export interface PlanGap {
  readonly kind: 'milestone-late' | 'decision-owes' | 'quiet-program' | 'goal-unmoved';
  /** The item, record, or lane it is about. */
  readonly key: string;
  readonly title: string;
  readonly url?: string;
  /** What is missing, in words. */
  readonly why: string;
}

/** How sure a finished item is, and so where its date comes from (VAN-3079): proof a machine read, a ticket the tracker closed, a person's approval, or a person's word. */
export type EndedBy = 'proof' | 'ticket' | 'approved' | 'attested';

export interface RoadmapItem {
  readonly key: string;
  readonly title: string;
  /** Its short name, a few words a bar or a stop can show whole. */
  readonly short?: string;
  /** The item it is a part of, when the reader may see it; it may not be drawn. */
  readonly parent?: string;
  readonly state: string;
  readonly stateText: string;
  readonly class: StateClass;
  /** The lane it sits in: its horizon, worked out from plans (VAN-3211), or its class when the kind has no horizon. */
  readonly lane: string;
  /** Its item page. */
  readonly url?: string;
  /** One line under the title: the question it asks, or the first line of its initiative. */
  readonly note?: string;
  readonly parts: { readonly done: number; readonly total: number };
  /** Its parts, first the open ones, for the card opened in place. */
  readonly partList?: readonly RoadmapPart[];
  /** The open plans that hold its open work, running first (VAN-3211): what puts an epic in Now or Next. */
  readonly plans?: readonly { readonly key: string; readonly title: string; readonly state: 'draft' | 'running' }[];
  /** Keys of the open items it waits on that the reader may see. */
  readonly waitsOn: readonly string[];
  /** The day its newest proof landed. */
  readonly proofAt?: string;
  /** The day it began: its first move into work, or the ticket's opening for an imported item. */
  readonly began?: string;
  /** The day it finished, and how sure that is: proven, a closed ticket, approved, or attested (VAN-3079). */
  readonly ended?: string;
  readonly endedBy?: EndedBy;
  /** Done on a person's word, and the proof it names has not certified it yet (VAN-3079). */
  readonly awaitsProof?: boolean;
  /** Its forecast finish: the median and the 85th percentile days, and in words how often such days held; in lanes by a field, with the day it began or starts at the median, which its team's load is counted from. */
  readonly forecast?: { readonly p50: string; readonly p85: string; readonly held?: string; readonly start?: string };
  /** The plan a person set, its start and end, drawn apart from what proof and forecast say. */
  readonly planned?: { readonly start?: string; readonly end?: string };
  /** The day it was promised, when it was. */
  readonly promised?: string;
  /** The agent working it now, in words. */
  readonly run?: string;
  /** It waits for a person to answer a question. */
  readonly asking?: boolean;
  /** Who answers for it, in words. */
  readonly owner?: string;
  /** For a kind that reads a due day: the day, and whether it is overdue or due soon. */
  readonly due?: { readonly date: string; readonly overdue: boolean; readonly soon: boolean };
  /** What the hub knows of it (VAN-3071): stale, quiet, blocked, awaits proof. */
  readonly facts?: readonly ItemFact[];
  /** Where its plan has a hole (VAN-3126). */
  readonly gaps?: readonly ItemGap[];
}

export interface RoadmapMilestone {
  readonly key: string;
  readonly title: string;
  readonly date?: string;
  readonly p50?: string;
  readonly p85?: string;
  /** How often such days held, in words. */
  readonly held?: string;
  readonly atRisk: boolean;
  /** The keys of the chain that sets its finish, first to last. */
  readonly path: readonly string[];
  /** Days each item toward it may slip before the milestone does. */
  readonly slack: Readonly<Record<string, number>>;
  /** The open items that work toward it directly. */
  readonly toward: readonly string[];
}

export interface RoadmapData {
  readonly kind: { readonly prefix: string; readonly name: string };
  /** Whether the reader may put its items in order: writes the kind's workspace, or for a lineup steers its scope. */
  readonly author?: boolean;
  /** The scope whose lineup orders it (VAN-3086): a drag places the item in that lineup, not among its kind. */
  readonly lineup?: string;
  /** Whether the lanes are the kind's horizons, which a person moves an item between; else they are its state classes, which only its proof moves. */
  readonly byHorizon?: boolean;
  /** The lanes in order: the horizon's choices, the state classes, or the map's places. */
  readonly lanes: readonly { readonly id: string; readonly text: string; /** Open items of any kind in a place, drawn or not. */ readonly work?: number }[];
  /** The lanes are places (VAN-3126): a program or a space each, every item's lane names its place, and the timeline draws a lane per place with its top items as bars. */
  readonly byPlace?: boolean;
  /** The lanes are the values of one field (VAN-3050), the team that owns the work or any other: every item's lane names its value, and the timeline draws a lane per value with the work itself as bars. */
  readonly lanesBy?: LaneField;
  /** The fields its lanes may be read by. */
  readonly laneFields?: readonly LaneField[];
  /** In lanes by team, each team's load over time against the hours it states. */
  readonly load?: readonly TeamLoad[];
  /** Every item the reader may see, in the kind's order: lane, then place, then newest. */
  readonly items: readonly RoadmapItem[];
  /** Today in the estate's time zone. */
  readonly today: string;
  readonly milestone?: RoadmapMilestone;
  /** The holes in the whole plan (VAN-3126), each with what is missing. */
  readonly gaps?: readonly PlanGap[];
  /** The keys drawn that wait on the reader to act: an answer, an approval (VAN-3126). */
  readonly waiting?: readonly string[];
  /** Every open milestone the items work toward, soonest first (VAN-3053); the first is `milestone`. */
  readonly milestones?: readonly RoadmapMilestone[];
  /** What is in flight, by initiative (VAN-3164, VAN-3165): each initiative's initiative, none for work under no initiative, and its started items with who holds each. Absent where no kind drawn counts started work. */
  readonly inFlight?: readonly FlightStream[];
  /** What is next, from the lineup every reader asks (VAN-3164, VAN-3165): each running initiative's next item, and what it passed over and why. */
  readonly next?: readonly NextStream[];
  /** How fast it fills and empties, in the hub's own words (VAN-3186). */
  readonly pulse?: RoadmapPulse & { readonly words: string };
  /** How far back the finished work here reaches (VAN-3051); absent when all of it is here. */
  readonly past?: RoadmapPast;
  /** Each owner with stated hours that holds work in its now, the furthest over first (VAN-3050). */
  readonly capacity?: readonly OwnerHours[];
}

/** A field a timeline's lanes may be read by, as `lanes` names it, and its word. */
export interface LaneField {
  readonly id: string;
  readonly text: string;
}

/** Where the finished work an answer carries stops (VAN-3051): every item finished after `from` is here, and `next` reads the page before it. */
export interface RoadmapPast {
  /** The day the oldest one here finished; others that finished that day may be on the next page. Today when none is here. */
  readonly from: string;
  readonly next: string;
}

/** An item as a level to open: the roadmap of it and everything below it. */
export interface LevelItem {
  readonly key: string;
  readonly title: string;
  readonly href: string;
}

/** What a roadmap's level bar shows its reader (VAN-3051), through part-of across kinds. */
export interface RoadmapLevels {
  /** The item the roadmap stands on, when it is one item's. */
  readonly here?: LevelItem;
  /** The parents above: one item's chain, top first, or every parent the items drawn have outside this roadmap. */
  readonly above: readonly LevelItem[];
  /** The kinds among the items drawn and all below them, from the top down. */
  readonly below: readonly { readonly kind: string; readonly name: string }[];
  /** The items one step down that have parts of their own. */
  readonly into: readonly LevelItem[];
  /** A list was cut: there are more items than it names. */
  readonly more?: true;
}

/** An owner, a team or a program, and the hours of work it holds in now against the hours a week it stated (VAN-3050). */
export interface OwnerHours {
  readonly scope: string;
  readonly name: string;
  /** The hours a week it stated. */
  readonly hours: number;
  /** The hours its open now work takes, by the measured time of each item's size. */
  readonly need: number;
  /** How many hours past its stated ones it holds; 0 when it fits. */
  readonly over: number;
  /** Its now items with no size, and with a size not measured yet: they add no hours. */
  readonly unsized: number;
  readonly unmeasured: number;
  /** All of it in the hub's own words. */
  readonly words: string;
}

/** One week of a team's load: the seven days from `from`, and the hours of its open work the forecast puts in them (VAN-3050). */
export interface LoadWeek {
  readonly from: string;
  /** All the team's open work the reader may see. */
  readonly need: number;
  /** The part of it this timeline draws. */
  readonly here: number;
  /** More than the hours the team states. */
  readonly over: boolean;
}

/** A team's load over time against the hours a week it states (VAN-3050), read from the forecasts of its open items. */
export interface TeamLoad {
  readonly scope: string;
  readonly name: string;
  /** The hours a week it states; absent when it states none, and then no week is over. */
  readonly hours?: number;
  readonly weeks: readonly LoadWeek[];
  /** Its open items that add no hours: with no size, with a size not measured yet, and with no forecast. */
  readonly unsized: number;
  readonly unmeasured: number;
  readonly undated: number;
  /** All of it in the hub's own words. */
  readonly words: string;
}

/** How fast a roadmap fills and empties (VAN-3186): items filed in each of the last four weeks, oldest first, and how long the items closed lately lived. */
export interface RoadmapPulse {
  readonly weeks: readonly [number, number, number, number];
  /** Items closed in the days it looks back over. */
  readonly closed: number;
  /** Of those, how many closed within a day of being filed. */
  readonly sameDay: number;
  /** Half of them lived under this many days. */
  readonly lifeDays?: number;
}

/** One initiative's next item in the lineup, or none, with each item it skipped and why. */
export interface NextStream {
  readonly stream?: { readonly key: string; readonly title: string; readonly url?: string };
  readonly item?: { readonly key: string; readonly title: string; readonly url?: string };
  readonly skipped: readonly { readonly key: string; readonly title: string; readonly why: string; readonly url?: string }[];
}

/** One initiative's started items: under way, or paused with nobody on them. */
export interface FlightStream {
  readonly stream?: { readonly key: string; readonly title: string; readonly url?: string };
  readonly items: readonly { readonly key: string; readonly title: string; readonly stateText: string; readonly url?: string; readonly holder?: string }[];
}

/** The reader's choices: the look, for a path the initiative it follows, and for the Schedule and Ranked the builders' schedule (VAN-3166). */
export interface RoadmapOptions {
  readonly look: RoadmapLook;
  readonly toward?: string | undefined;
  readonly schedule?: ScheduleData | undefined;
}

/** A line of text placed at its baseline, cut to fit. */
export interface Label {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly anchor?: 'start' | 'end' | 'middle';
}

/** How a mark is tinted: by class, or by what it warns of. */
export type Tone = StateClass | 'late' | 'asking' | 'quiet';

/** How a bar or a stop reads: finished, under way (solid to today), or not started (dashed). */
export type SpanKind = 'done' | 'building' | 'planned';

/** The item a mark stands for, and its page. */
interface Linked {
  readonly key: string;
  readonly url?: string;
}

export type Mark =
  /** An initiative's lane: its band across the scale, and at the left its name, its parts done, when it lands, and a meter. Hue -1 is the lane of work under no initiative. */
  | ({ readonly t: 'outcome'; readonly key?: string; readonly url?: string; readonly hue: number; readonly name: Label; readonly facts: Label; /** Its load against its hours, in words; over them reads as a warning. */ readonly load?: { readonly label: Label; readonly over: boolean }; readonly meter?: Rect & { readonly share: number }; /** The initiative's own plan and its forecast band, shaded behind its parts (VAN-3053). */ readonly plan?: { readonly x: number; readonly w: number }; readonly band?: { readonly x: number; readonly w: number } } & Rect)
  /** One part on the scale: solid to `solid`, its landing window striped, dashed when not started, and its name on it. */
  | ({ readonly t: 'span'; readonly hue: number; readonly kind: SpanKind; readonly solid?: number; readonly window?: { readonly x: number; readonly w: number }; readonly blocked: boolean; readonly opens: boolean; readonly label: Label } & Linked & Rect)
  /** One item in the flow of waits: its title, the work, on up to two lines, and its key under it in its initiative's color. */
  | ({ readonly t: 'card'; readonly hue: number; readonly kind: SpanKind; readonly blocked: boolean; readonly opens: boolean; readonly lines: readonly Label[]; readonly id: Label } & Linked & Rect)
  /** A stop on an initiative's path; the first not finished is marked here. */
  | ({ readonly t: 'stop'; readonly hue: number; readonly kind: SpanKind; readonly here: boolean; readonly blocked: boolean; readonly x: number; readonly y: number; readonly r: number; readonly name: Label; readonly date: Label } & Linked)
  /** The line between two stops, travelled up to where the path stands. */
  | { readonly t: 'rail'; readonly hue: number; readonly x1: number; readonly x2: number; readonly y: number; readonly travelled: boolean }
  /** Where a path ends: the initiative landing, and when. */
  | { readonly t: 'terminus'; readonly hue: number; readonly x: number; readonly y: number; readonly r: number; readonly landed: boolean; readonly label: Label; readonly date: Label }
  | { readonly t: 'tick'; readonly x: number; readonly y1: number; readonly y2: number; readonly label: Label }
  | { readonly t: 'today'; readonly x: number; readonly y1: number; readonly y2: number; readonly label: Label }
  /** A waits-on link, from the end of the work waited on to the start of the work that waits; late when the first's forecast passes the day the second needs it by (VAN-3053). */
  | { readonly t: 'wait'; readonly from: string; readonly to: string; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number; readonly late: boolean }
  /** A team's load along the foot of its lane (VAN-3050): a column a week, the part this timeline draws inside it, and a line at the hours the team states. */
  | ({ readonly t: 'load'; readonly hue: number; readonly weeks: readonly { readonly x: number; readonly w: number; readonly top: number; readonly here: number; readonly over: boolean; readonly label?: Label }[]; readonly line?: number } & Rect)
  | { readonly t: 'milestone'; readonly x: number; readonly y: number; readonly size: number; readonly atRisk: boolean; readonly label: Label; readonly line?: { readonly y1: number; readonly y2: number } }
  | { readonly t: 'note'; readonly label: Label; readonly tone: Tone | 'muted' };

/** A placed roadmap: its marks and the boxes a reader can point at, by item key. */
export interface RoadmapLayout {
  readonly look: RoadmapLook;
  readonly width: number;
  readonly height: number;
  readonly marks: readonly Mark[];
  readonly boxes: readonly ({ readonly id: string; readonly name: string } & Rect)[];
}
