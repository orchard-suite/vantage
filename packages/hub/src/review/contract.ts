/**
 * A finished sprint's review (VAN-3211), as the hub answers it and the app
 * draws it: its time on one clock, then each piece of work with the problem
 * it solved, how it is now, and its screens, with what does not match what
 * was approved first. The app imports this file, so it imports only shapes.
 */
import type { Phase } from '../tracking/plan-clock.ts';
import type { ReviewWork } from '../tracking/plan-review.ts';

export type { Phase };

/** A part of a picture, as fractions of it. */
export interface Region {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A picture on an item: the item that holds it, the file, and where it is served. */
export interface ReviewPicture {
  readonly item: string;
  readonly file: string;
  readonly src: string;
  /** The screen it is of. */
  readonly screen: string;
}

/** A piece of work, as a line of the page names it. */
export interface ReviewWorkRef {
  readonly key: string;
  readonly title: string;
  readonly url: string;
}

/** A piece of work still to do, and whether a builder has it now. */
export interface ReviewLeft extends ReviewWorkRef {
  readonly going?: true;
}

/** One screen the sprint changed: how it looks now, and how it looked before, when a picture shows it. */
export interface ReviewScreen {
  readonly name: string;
  readonly item: ReviewWorkRef;
  readonly before?: ReviewPicture;
  readonly after: ReviewPicture;
}

/** A question its builder asked, what it was answered, and the minutes it waited. */
export interface ReviewAsk {
  /** Whom it asked: `you` for the reader, one person by name, or `people`. */
  readonly who: string;
  readonly question: string;
  readonly answer: string;
  readonly minutes: number;
}

/** One piece of work that shipped: the problem, how it is now, and what shows it. */
export interface ReviewPiece extends ReviewWorkRef {
  /** Bug, when it was one. */
  readonly kind?: string;
  /** It joined after the start. */
  readonly added?: true;
  /** Why it was wanted, and what it does now, each in its item's own words. */
  readonly was?: string;
  readonly now?: string;
  readonly screens: readonly ReviewScreen[];
  readonly asked: readonly ReviewAsk[];
  /** What its builder measured, from a note that begins `Measured`. */
  readonly measured: readonly string[];
  readonly checks: readonly { readonly text: string; readonly met: boolean }[];
  /** The release that carries it, by its tag. */
  readonly out?: string;
  /** Minutes it was being built. */
  readonly built?: number;
  /** It has no picture: the reason its builder gave, or `none` for a changed screen with no reason. */
  readonly unseen?: { readonly why?: string };
}

/** The work of one epic, or the work that is part of none. */
export interface ReviewEpic {
  /** None for the work that is part of no epic, or of one the reader may not see. */
  readonly epic?: ReviewWorkRef;
  /** Its showcase's one sentence, and where the showcase reads. */
  readonly says?: string;
  readonly page?: string;
  /** How many of its parts are done, and the open ones. */
  readonly parts?: { readonly done: number; readonly of: number; readonly left: readonly ReviewLeft[] };
  readonly pieces: readonly ReviewPiece[];
}

/** A stretch of time on the clock, as fractions of the whole. */
export interface ReviewBar {
  readonly phase: Phase;
  readonly at: number;
  readonly w: number;
}

/** Where the time went, from its start to its close. */
export interface ReviewClock {
  /** From 9:20 AM to 10:09 AM. */
  readonly from: string;
  readonly to: string;
  /** Whole minutes of each part, which add up to `total`. */
  readonly minutes: Readonly<Record<Phase, number>> & { readonly total: number };
  readonly bars: readonly ReviewBar[];
  readonly ticks: readonly { readonly at: number; readonly says: string }[];
  /** How many pieces waited for an answer, and whose: `you` for the reader's, one person by name, or `people`. */
  readonly asked?: { readonly pieces: number; readonly who: string };
  /** Each piece of work on the same clock; none for a sprint of one that shipped. */
  readonly lanes: readonly (ReviewWorkRef & { readonly outcome: ReviewWork['outcome']; readonly bars: readonly ReviewBar[]; /** Minutes it was built. */ readonly built?: number; /** How often a sprint moved it on unfinished, in words, when twice or more. */ readonly carried?: string })[];
}

/** What the sprint held, and how it ended. Work that joined counts in `added` and in how it ended. */
export interface ReviewCounts {
  readonly held: number;
  readonly added: number;
  readonly shipped: number;
  readonly moved: number;
  readonly removed: number;
  readonly dropped: number;
  readonly open: number;
  /** The sprint what was open moved to. */
  readonly next?: string;
}

/** What a finished screen was held against: the drawing its person approved, or a line of its program's standard. */
export type Against = { readonly drawing: ReviewPicture; readonly region?: Region } | { readonly line: string; readonly ref: string; readonly program: string };

/** One place where a finished screen does not match what was approved. */
export interface ReviewFinding {
  readonly id: string;
  readonly says: string;
  readonly item: ReviewWorkRef;
  readonly shipped: ReviewPicture;
  readonly region?: Region;
  readonly against: Against;
}

/** Something said in an earlier review whose work is done: the words, what they were said on, and how it looks now. */
export interface ReviewSaid {
  readonly id: string;
  readonly words: string;
  readonly on?: { readonly picture: ReviewPicture; readonly region?: Region };
  readonly now?: ReviewPicture;
  readonly by: ReviewWorkRef;
}

/** A comment of this review, and what it became: a piece of work, a rule every builder is held to, or both. */
export interface ReviewMade {
  readonly id: string;
  readonly words: string;
  /** Where it was said: a screen, a piece of work, an epic, or the whole sprint. */
  readonly place: string;
  readonly work?: ReviewWorkRef & { /** The plan it waits in; none for the backlog. */ readonly plan?: string; readonly done?: true };
  readonly rule?: { readonly url: string; readonly standard: string };
}

/** Where a rule its owner keeps is written, and where the ones there are read. */
export interface ReviewRules {
  /** What the standard is of, by name. */
  readonly of: string;
  readonly url: string;
}

export interface ReviewPage {
  /** Open for its owner; over, once they finished or skipped it; or from before a sprint asked for a review. */
  readonly state: 'open' | 'over' | 'past';
  /** Its page's own layer of comments (VAN-5068), and the space its files sit in. */
  readonly layer: string;
  /** Set once its owner ended it: how, and when, as a sentence reads it. */
  readonly ended?: { readonly how: 'finished' | 'skipped'; readonly by: string; readonly when: string };
  /** The reader answers for the plan, so they comment, finish, and skip. */
  readonly yours?: true;
  /** Who does, when it is not the reader. */
  readonly owner?: string;
  /** The one sentence of what it did, from its own showcase or its one epic's. */
  readonly says?: string;
  readonly counts: ReviewCounts;
  readonly clock?: ReviewClock;
  /** Set when it closed without running: the work still to do, and what shipped without it. */
  readonly never?: { readonly todo: readonly ReviewLeft[]; readonly shipped: readonly ReviewWorkRef[] };
  /** The hub still holds pictures against what was approved. */
  readonly checking?: true;
  /** Screens it tried and could not hold against anything. */
  readonly unchecked?: { readonly n: number; /** Its owner may have them looked at again. */ readonly again?: true };
  readonly findings: readonly ReviewFinding[];
  readonly said: readonly ReviewSaid[];
  readonly epics: readonly ReviewEpic[];
  /** The plan a comment's work joins: the owner's next draft; none sends it to the backlog. */
  readonly goes?: string;
  /** Where the reader may keep a rule. */
  readonly rules?: ReviewRules;
  /** The item a showcase of this sprint is asked of, whether one is made when asked, where the one it has reads, and who the one being written is for. */
  readonly showcase?: { readonly item: string; readonly makes?: true; readonly page?: string; readonly asked?: { readonly for?: string } };
  readonly made?: readonly ReviewMade[];
}

/** What a kept rule answers: its record, and the words it holds. */
export interface RuleKept {
  readonly ref: string;
  readonly url: string;
  readonly line: string;
  /** It waits for the standard's steward. */
  readonly waits?: true;
}

/** What the Inbox's card shows of a review: its figures, and a few of its screens. */
export interface ReviewCard {
  readonly plan: string;
  readonly finished: string;
  readonly shipped: number;
  readonly screens: number;
  readonly off: number;
  readonly pictures: readonly { readonly name: string; readonly src: string }[];
}

/** What a person's request got them: each piece of work that shipped for it, with its screens before and after. */
export interface AskedGot {
  /** The day the last of it shipped. */
  readonly shipped: string;
  /** The sprint it shipped in, when it was one. */
  readonly plan?: string;
  readonly got: readonly { readonly by: ReviewWorkRef; readonly says?: string; readonly screens: readonly ReviewScreen[] }[];
}

/** What a finish answers: the work each comment became. */
export interface ReviewSent {
  readonly made: readonly { readonly key: string; readonly href: string }[];
  readonly line: string;
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

const HOUR = 60;
const DAY = 24 * HOUR;
/** Two days and more read in days. */
const IN_DAYS = 2 * DAY;
/** Minutes in their largest two units, each with its words. */
function spanOf(minutes: number, day: readonly [string, string], hour: readonly [string, string], minute: readonly [string, string], and: string): string {
  const say = (n: number, [one, many]: readonly [string, string]): string => `${n}${n === 1 ? one : many}`;
  const inDays = minutes >= IN_DAYS;
  const all = inDays ? Math.round(minutes / HOUR) : minutes;
  const per = inDays ? 24 : HOUR;
  const [big, small] = inDays ? [day, hour] : [hour, minute];
  const [whole, rest] = [Math.floor(all / per), all % per];
  return [...(whole ? [say(whole, big)] : []), ...(rest || !whole ? [say(rest, small)] : [])].join(and);
}
/** 49 min, 4 h 29 min, 7 days 6 h. */
export const minutesShort = (n: number): string => spanOf(n, [' day', ' days'], [' h', ' h'], [' min', ' min'], ' ');
/** 49 minutes, 4 hours and 29 minutes, 7 days and 6 hours. */
export const minutesLong = (n: number): string => spanOf(n, [' day', ' days'], [' hour', ' hours'], [' minute', ' minutes'], ' and ');

/** A review in a line: 7 pieces of work shipped, and 5 screens changed. 2 of them do not match what was approved. */
export function reviewSays(c: Pick<ReviewCard, 'shipped' | 'screens' | 'off'>): string {
  const shipped = `${plural(c.shipped, 'piece')} of work shipped`;
  const screens = c.screens ? `, and ${plural(c.screens, 'screen')} changed.` : '. No picture shows a changed screen.';
  return `${shipped}${screens}${c.off ? ` ${c.off} of them ${c.off === 1 ? 'does' : 'do'} not match what was approved.` : ''}`;
}

/** The same as a row of the Inbox says it. */
export const reviewLine = (c: Pick<ReviewCard, 'shipped' | 'off'>): string => `${c.shipped} shipped${c.off ? `, ${plural(c.off, 'screen')} ${c.off === 1 ? 'does' : 'do'} not match` : ''}`;
