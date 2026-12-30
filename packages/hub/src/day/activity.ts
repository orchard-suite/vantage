/**
 * A person's day as activity (VAN-3157, VAN-5052): what came and went in
 * their mail, the meetings and calls they sat in, and the items they
 * closed. Each source of it is a plugin (`sources/`) that turns one
 * product's answers into activity; the fold (`fold.ts`) turns a day of it
 * into the chapters Today and the text form tell. The hub's own sources
 * are read when a day is asked for; the live ones are kept as the hub's
 * copy of the person's day (`copy.ts`, VAN-3192).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { GateSaid } from '../live/gate.ts';
import type { RunPiece } from '@vantage/layout/run-lane';
import type { Line, PhoneCall } from './phone.ts';

/**
 * The kinds a day holds: two of mail, two of Teams messages (a chat's or a channel's), two of talk, the work closed, the asks
 * that came to the person, their agents' runs (VAN-5057), the calendar entries that are no meeting (time off, a block of
 * focus), what was made for them (a journal day, a job's delivery, a showcase), and a call to a queue they answer or run.
 */
export type ActivityKind = 'mail-in' | 'mail-out' | 'said-in' | 'said-out' | 'meeting' | 'call' | 'closed' | 'asked' | 'run' | 'entry' | 'made' | 'phone';

/** The kinds of the Comms lane: what came and went by mail and on Teams. */
export const COMMS: readonly ActivityKind[] = ['mail-in', 'mail-out', 'said-in', 'said-out'];
export const isSaid = (a: Pick<Activity, 'kind'>): boolean => a.kind === 'said-in' || a.kind === 'said-out';

/** The kinds the fold tells as chapters; an ask and a run sit beside them, on lanes of their own. */
export const CHAPTERED: readonly ActivityKind[] = ['mail-in', 'mail-out', 'meeting', 'call', 'closed'];

/** How a calendar entry shows the person's time, as Outlook says it. */
export type ShowAs = 'free' | 'tentative' | 'busy' | 'oof' | 'elsewhere';
/** Where a meeting is joined: the app its join link opens, or a link of some other kind. */
export type JoinsOn = 'teams' | 'zoom' | 'meet' | 'webex' | 'link';
/** Where a mail went after it came: the bin, the archive, or a folder of the person's own. */
export type MovedTo = 'deleted' | 'archived' | 'filed';
/** How an ask came off the person's plate. */
export type Settled = 'approved' | 'declined' | 'answered';
/** What was made for the person. */
export type MadeKind = 'journal' | 'delivery' | 'showcase';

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
  /** How many people a meeting or a call held, the person among them. */
  readonly people?: number;
  /** A meeting: the directory id of each of its first people, in `who`'s order, for their photo; null for one who is no colleague. */
  readonly faces?: readonly (string | null)[];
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
  /** An open ask: what it asks in its own words, when its title is only its item's, and the page of what it is about. */
  readonly asks?: string;
  readonly page?: string;
  /** An open ask an agent sent: how many agents stopped to wait for it, and how many items it holds up. */
  readonly behind?: { readonly agents?: number; readonly items?: number };
  /** A settled ask: the first run that took the item up after, so what the person's yes started. */
  readonly started?: { readonly at: string; readonly key: string; readonly href: string };
  /** A run: how it stands, and its row on the agents' lane when two ran at once is the page's to work out. */
  readonly run?: 'working' | 'waiting' | 'stopped' | 'finished';
  /** A run on an item: every run of its piece, what happened to it, and how it ended. None on a job's run, which is a tick. */
  readonly piece?: RunPiece;
  /** A run no person started: a job's or a routine's. */
  readonly job?: boolean;
  /** A meeting or an entry: how it shows the person's time. */
  readonly show?: ShowAs;
  /** An entry that fills the whole day. */
  readonly allDay?: boolean;
  /** A meeting: the app it is joined on, and its join link. `href` is the entry in the calendar. */
  readonly joins?: JoinsOn;
  readonly join?: string;
  /** A mail in: sent from outside the person's organization, by their manager, marked important, or sorted out of Focused. A mail out: sent to anyone outside, or to the manager. A Teams message: written by the manager, or by the person in a chat the manager is in. */
  readonly outside?: boolean;
  readonly manager?: boolean;
  readonly important?: boolean;
  readonly other?: boolean;
  /** A mail in from inside: from a mailbox that is no person (an alert), or from a colleague, by their directory id, which reads their photo. A mail out: its first recipient's id, when a colleague. */
  readonly alert?: boolean;
  readonly photo?: string;
  /** A mail in that names the person in neither To nor Cc: it came through a list or a group. */
  readonly listed?: boolean;
  /** A mail in from a person that waits on this reader: they neither answered, deleted, nor archived it, and it is its conversation's newest. */
  readonly owed?: boolean;
  /** A meeting the person declined, or has not answered. */
  readonly declined?: boolean;
  readonly unanswered?: boolean;
  /** A meeting: the people in it from outside the organization, the first by name, and how many. */
  readonly guests?: { readonly names: readonly string[]; readonly n: number };
  /** A meeting that repeats: its series, by which its last sitting is found. */
  readonly series?: string;
  /** A Teams message: the conversation it is in, which its card reads the words of, live: `chat:<chat>` or `post:<team>/<channel>/<first post>`. Its words are never kept. */
  readonly conv?: string;
  /** A Teams message in a channel: the team and channel, as "Team › Channel". None for a chat. */
  readonly channel?: string;
  /** A Teams message no person wrote: an app's or a bot's, a workflow's, or a card alone. */
  readonly bot?: boolean;
  /** A Teams message in a channel: it names the person, or it is in a thread they posted in. */
  readonly mention?: boolean;
  readonly joined?: boolean;
  /** A mail in: what the person last did with it, and the id of the sent mail of the day that answers it. */
  readonly answered?: 'replied' | 'forwarded';
  readonly answer?: string;
  /** A mail in: where it went since it came, and the folder's name when it was filed. */
  readonly moved?: MovedTo;
  readonly folder?: string;
  /** A mail or a Teams message out: the id of the one of the day it answers. */
  readonly replyTo?: string;
  /** An ask: how it came off the person's plate; `end` is when. */
  readonly settled?: Settled;
  /** What was made for the person, and who made it. */
  readonly made?: MadeKind;
  readonly by?: string;
  /** What was made: the one page its versions share, whether a person's press made it, and whether they have not opened it. */
  readonly group?: string;
  readonly hand?: boolean;
  readonly unread?: boolean;
  /** A job's page that was due and did not come, in plain words; or one still to come today, at `at`. */
  readonly missed?: string;
  readonly due?: boolean;
  /** A stretch of the journal's writing: how many times it was written, and each day's page when it wrote more than one. */
  readonly times?: number;
  readonly pages?: readonly { readonly title: string; readonly href: string; readonly times: number }[];
  /** A call to a queue the person answers or runs. */
  readonly phone?: PhoneCall;
}

/** The instants a day runs between, in the estate's calendar, and the day it is. */
/** Every colleague's photo id a mark draws: a mail's sender or first recipient, a meeting's faces. */
export const photoIdsOf = (a: Activity): string[] => [...(a.photo ? [a.photo] : []), ...(a.faces ?? []).filter((f): f is string => !!f)];

export interface DayWindow {
  readonly day: string;
  readonly start: Date;
  readonly end: Date;
}

/** One call to a product, as the person, at a path under it: its status and its parsed body; with `file`, its body as a file. */
export type ProductCall = (path: string, query?: Readonly<Record<string, string>>, file?: 'file') => Promise<ProductAnswer>;
export interface ProductAnswer {
  readonly status: number;
  readonly body: unknown;
  /** The answer's body as a file, when the call asked for one: its type and its bytes in base64. */
  readonly file?: { readonly type: string; readonly data: string };
  /** The gate's own word on the call, for a refusal or a cut answer. */
  readonly said: GateSaid;
}

/** Why a source has nothing to say for a person: they have not signed in for their tools yet, the organization has not switched them on, none of the tools switched on reads the source's product, a switched tool's new version waits on an admin to turn it on, or the product did not answer. */
export type SourceGap = 'sign-in' | 'off' | 'unreached' | 'waiting' | 'failed';

/** What the hub hands a source: the person's reads at a product, by its host; none when no tool of theirs reads there. */
export interface SourceTools {
  readonly reads: (host: string) => ProductCall | undefined;
  /** The person, by the address their tools act as. */
  readonly person?: string;
  /** Why there are no tools at all, when there are none. */
  readonly gap?: SourceGap;
  /** Whether a switch that is behind the catalog holds a tool for a product, by its host: with no tool of theirs there, the product waits on an admin to turn the newer version on. */
  readonly behind?: (host: string) => boolean;
}

export interface SourceRead {
  readonly activity: readonly Activity[];
  readonly gap?: SourceGap;
  /** The call queues the person answers or runs, quiet ones among them. */
  readonly lines?: readonly Line[];
}

/** A source of activity: one file under `sources/`, with fixture tests. */
export interface DaySource {
  readonly name: string;
  /** Whether it reads another product, so the hub keeps a copy of it; one that does not reads before any of them answers. */
  readonly live: boolean;
  /** A live source that reads as the person without their tools at the gate: a person with none of them switched on still has it. */
  readonly own?: true;
  /** The kinds of activity it fills: a lane Today draws only while a source that fills it is connected. */
  readonly kinds: readonly ActivityKind[];
  read(ctx: AppContext, p: Principal, w: DayWindow, tools: SourceTools): Promise<SourceRead>;
}

/** Minutes between two instants. */
export const minutes = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / 60_000;
