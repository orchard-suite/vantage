/**
 * A person's day as activity (VAN-3157, VAN-5052): what came and went in
 * their mail, the meetings and calls they sat in, and the items they
 * closed. Each source of it is a plugin (`sources/`) that turns one
 * product's answers into activity; the fold (`fold.ts`) turns a day of it
 * into the chapters Today and the text form tell. Nothing here is kept:
 * a day is read when it is asked for.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { GateSaid } from '../live/gate.ts';

/** The kinds a day holds: two of mail, two of talk, the work closed, the asks that came to the person, and their agents' runs (VAN-5057). */
export type ActivityKind = 'mail-in' | 'mail-out' | 'meeting' | 'call' | 'closed' | 'asked' | 'run';

/** The kinds the fold tells as chapters; an ask and a run sit beside them, on lanes of their own. */
export const CHAPTERED: readonly ActivityKind[] = ['mail-in', 'mail-out', 'meeting', 'call', 'closed'];

/** Where a meeting's transcript is: ready to open, not posted yet, or never made. */
export type TranscriptState = 'ready' | 'waiting' | 'none';

/** One thing that happened in the person's day. Times are ISO instants. */
export interface Activity {
  /** Unique within its source and day. */
  readonly id: string;
  readonly kind: ActivityKind;
  readonly at: string;
  /** When a meeting or a call ended. */
  readonly end?: string;
  /** A mail's subject, a meeting's title, a call's other side, an item's title. */
  readonly title: string;
  /** Who else was in it: a mail's sender or first recipients, a meeting's people. */
  readonly who: readonly string[];
  /** How many people a meeting held, when more than `who` names. */
  readonly people?: number;
  /** Where it lives: the mail in Outlook, the meeting in Teams, the item on its page. */
  readonly href?: string;
  /** A meeting's transcript, when the source can tell. */
  readonly transcript?: TranscriptState;
  /** What the hub's transcript reader opens a ready transcript by. */
  readonly transcriptRef?: string;
  /** A call: whether the person placed it or took it. */
  readonly dir?: 'in' | 'out';
  /** An item's key. */
  readonly key?: string;
  /** An item an agent closed for the person. */
  readonly byAgent?: boolean;
  /** An ask's lane: what the person is asked to do. */
  readonly lane?: 'approve' | 'answer' | 'decide' | 'do';
  /** A run: how it stands, and its row on the agents' lane when two ran at once is the page's to work out. */
  readonly run?: 'working' | 'waiting' | 'stopped' | 'finished';
}

/** The instants a day runs between, in the estate's calendar, and the day it is. */
export interface DayWindow {
  readonly day: string;
  readonly start: Date;
  readonly end: Date;
}

/** One call to a product, as the person, at a path under it: its status and its parsed body. */
export type ProductCall = (path: string, query?: Readonly<Record<string, string>>) => Promise<ProductAnswer>;
export interface ProductAnswer {
  readonly status: number;
  readonly body: unknown;
  /** The gate's own word on the call, for a refusal or a cut answer. */
  readonly said: GateSaid;
}

/** Why a source has nothing to say for a person: they have not signed in for their tools yet, the organization has not switched them on, none of the tools switched on reads the source's product, or the product did not answer. */
export type SourceGap = 'sign-in' | 'off' | 'unreached' | 'failed';

/** What the hub hands a source: the person's reads at a product, by its host; none when no tool of theirs reads there. */
export interface SourceTools {
  readonly reads: (host: string) => ProductCall | undefined;
  /** The person, by the address their tools act as. */
  readonly person?: string;
  /** Why there are no tools at all, when there are none. */
  readonly gap?: SourceGap;
}

export interface SourceRead {
  readonly activity: readonly Activity[];
  readonly gap?: SourceGap;
}

/** A source of activity: one file under `sources/`, with fixture tests. */
export interface DaySource {
  readonly name: string;
  /** Whether it reads through the person's tools at the gate; one that does not reads before the gate answers. */
  readonly live: boolean;
  /** The kinds of activity it fills: a lane Today draws only while a source that fills it is connected. */
  readonly kinds: readonly ActivityKind[];
  read(ctx: AppContext, p: Principal, w: DayWindow, tools: SourceTools): Promise<SourceRead>;
}

/** Minutes between two instants. */
export const minutes = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / 60_000;
