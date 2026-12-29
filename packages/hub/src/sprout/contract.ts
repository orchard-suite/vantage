/**
 * The one contract between Sprout's chat and the hub (VANR-316): what a conversation's stream carries, and what
 * the chat sends back. The app and the server both import it, so it imports nothing and checks its own shapes.
 * Every event is stored with its place in the conversation (`seq`); a reader that opens late or comes back reads
 * every event after the last one it holds, then the live ones, so nothing is doubled or lost.
 */
import { isPageRef, type PageRef } from './page-ref.ts';
import { isToolCard, isToolResult, isToolStep, type ToolCard, type ToolResult, type ToolStep } from './tool-card-contract.ts';
import type { SproutAttachment } from './attachment-kinds.ts';
import { isHeld, type ActOutcome, type HeldAct } from './held-shape.ts';
import { isOfferCard, isOfferEnd, type OfferCard, type OfferEnd, type OfferPress } from './offer-shape.ts';
import type { ChatMark } from './mark-shape.ts';
import { isMadeThing, isTurnThings, type MadeThing, type Source, type TurnLink } from './turn-things-shape.ts';

export type { ActOutcome, HeldAct, VoiceLine } from './held-shape.ts';
export type { MadeThing, Source, TurnLink } from './turn-things-shape.ts';
export type { AskedQuestion } from './asked-shape.ts';
export type { NewsLine } from '../tracking/wake-words.ts';
export { attachmentPath, forkPath, pagePath, questionsPath, rowsPath, rowsSavePath, SPROUT_API, transcriptPath } from './paths.ts';
import { readPoints, type GoPoints } from '../go/acts.ts';
import { isNews, type NewsLine } from '../tracking/wake-words.ts';

/** Where a conversation stands, as its list shows it (VAN-5027). */
export type ConversationState = 'working' | 'waiting' | 'done' | 'failed';

/** How hard the model thinks, as Claude Code names its levels; none is the model's own default. */
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

/** What the hub's agent is named (VAN-5025), and goes by in a conversation whose persona gives it no other name. */
export const SPROUT_NAME = 'Sprout';
/** A name a persona may give Sprout (VAN-5046): up to 40 letters, digits, spaces, and marks a name holds, from a letter or a digit on. */
export const PERSONA_CALLED = /^[\p{L}\p{N}](?:[\p{L}\p{M}\p{N} .'\u2019-]{0,38}[\p{L}\p{M}\p{N}.])?$/u;

/** A persona a conversation named and could not follow: it was turned off, closed to the person, or is gone. */
export interface PersonaFell {
  readonly from: string;
  readonly why: 'off' | 'closed' | 'gone';
}

/** What a conversation says when its persona changes: it fell back from one it could not follow, or the person picked another. */
export function personaLine(to: string | null, fell?: PersonaFell): string {
  const now = to ? `the ${to} persona` : 'no persona';
  if (!fell) return `Follows ${now} from here`;
  const cause = fell.why === 'off' ? 'was turned off' : fell.why === 'closed' ? 'is no longer open to you' : 'is gone';
  return `The ${fell.from} persona ${cause}, so this conversation follows ${now} from here`;
}

export type { SproutModel, SproutModels, SproutReach } from './model-contract.ts';
export { PAGE_ACTS, PAGE_LIMITS, type PageAct, type PageActKind, type PageRef, type PageThing } from './page-ref.ts';
export { ATTACHMENT_IMAGE_TYPES, ATTACHMENT_MAX_BYTES, ATTACHMENTS_PER_MESSAGE, attachmentKind, attachmentType, type AttachmentKind, type SproutAttachment } from './attachment-kinds.ts';

export interface Tokens {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

export interface QuestionOption {
  readonly label: string;
  readonly description: string;
}

/** One question Sprout asks, with its choices; the person may always answer in their own words. */
export interface Question {
  readonly question: string;
  readonly header: string;
  readonly options: readonly QuestionOption[];
  readonly multiSelect: boolean;
}

export interface Todo {
  readonly content: string;
  readonly status: 'pending' | 'in_progress' | 'completed';
  readonly activeForm: string;
}

/**
 * What Sprout waits on: answers to its questions, a yes to the plan it
 * proposed, or a secret the person types into a private card. A secret
 * goes from the card to the hub's sealed store under `name`; Sprout and
 * the conversation only ever hold the name. `replaces` says a secret of
 * that name is already stored.
 */
export type Ask =
  | { readonly kind: 'question'; readonly questions: readonly Question[] }
  | { readonly kind: 'plan'; readonly plan: string }
  | { readonly kind: 'secret'; readonly name: string; readonly label: string; readonly reason: string; readonly replaces: boolean };

/** The person's answer: each question's text to its answer, a yes or no to a plan with an optional note, or whether a secret was saved. */
export interface Answer {
  readonly answers?: Readonly<Record<string, string>> | undefined;
  readonly allow?: boolean | undefined;
  readonly note?: string | undefined;
  readonly saved?: boolean | undefined;
}

export type TurnOutcome = 'done' | 'stopped' | 'failed';

/** Why a turn moved to another engine copy: its copy was told to stop, or its copy was lost. */
export type TurnMove = 'stopping' | 'lost';

/** The limit that cut a turn short: its steps, its own cost, or what its person or the organization had left to spend (VAN-5033). */
export type TurnLimit = 'steps' | 'cost' | 'allowance' | 'budget';
/** Where the model's usage limits stand: under them, near one, or out. */
export type LimitStatus = 'allowed' | 'allowed_warning' | 'rejected';

/**
 * The thing a conversation was opened from (VAN-5039): a card's item or a
 * job's run, its link and title, and what the card showed, as Markdown
 * Sprout reads before the person's first words. Opening it moves nothing.
 */
export interface About {
  readonly href: string;
  readonly title: string;
  readonly text: string;
  /** The conversation works its item: a run Start began, or a step's button. Opening any other moved nothing. */
  readonly works?: true;
}

/**
 * What a conversation is opened from: an item, or a job's run by its id, or
 * any thing by its address, which opens the one conversation its person has
 * on it (VAN-5021 point 7); the `step` an item stands in, whose button the
 * person pressed (VAN-5043); an item the person started, whose work it does
 * from go; or a plan the person had read again.
 */
export type AboutRef = { readonly item: string; readonly step?: true | undefined; readonly start?: true | undefined; readonly refresh?: true | undefined } | { readonly run: string } | { readonly thing: string };

/** One fact about a conversation, in the order it happened. */
export type EventBody =
  /** The conversation was opened from a thing, with what its card showed. */
  | { readonly kind: 'about'; readonly about: About }
  /**
   * A message the person wrote, now taken into the conversation. `fresh`: its turn began a new session, which sees nothing said before it.
   * `resumes`: the person pressed Resume on the turn it names, which the hub had cut short, and wrote nothing; its text is that turn's message.
   * `hub`: the hub sent it, not the person, as it sends `/compact` to a quiet conversation (VAN-5042 point 8). `points`: what a door outside the hub handed in with it (VAN-5076). `news`: it wakes the chief of staff, and the chat draws a line for each thing in it (VAN-5041 point 15); empty when nothing is new for the person.
   */
  | { readonly kind: 'sent'; readonly id: string; readonly text: string; readonly page?: PageRef; readonly fresh?: true; readonly resumes?: string; readonly attachments?: readonly SproutAttachment[]; readonly points?: GoPoints; readonly hub?: true; readonly news?: readonly NewsLine[] }
  /** A message the person wrote while Sprout worked; it waits, and may be edited or dropped until taken. */
  | { readonly kind: 'queued'; readonly id: string; readonly text: string; readonly page?: PageRef; readonly fresh?: true; readonly attachments?: readonly SproutAttachment[]; readonly points?: GoPoints; readonly hub?: true; readonly news?: readonly NewsLine[] }
  | { readonly kind: 'queue.edited'; readonly id: string; readonly text: string }
  | { readonly kind: 'queue.dropped'; readonly id: string }
  /** The person sent a waiting message now: it goes ahead of the rest that wait. */
  | { readonly kind: 'queue.ahead'; readonly id: string }
  /** The message waits to be let in: every slot is taken (`slots`), its person already runs as many turns as one person may (`person`), or holds as many conversations open on the shared host as one may (`hosted`). */
  | { readonly kind: 'queue.waiting'; readonly id: string; readonly why: 'slots' | 'person' | 'hosted' }
  | { readonly kind: 'turn.started'; readonly turn: string; readonly model: string }
  /** More of the answer's text, or of its thinking: `block` counts the answer's parts from 0. */
  | { readonly kind: 'text'; readonly turn: string; readonly block: number; readonly delta: string }
  | { readonly kind: 'thinking'; readonly turn: string; readonly block: number; readonly delta: string }
  /** A tool call; `parent` is the call of the subagent it runs under. */
  | { readonly kind: 'tool.started'; readonly turn: string; readonly call: string; readonly name: string; readonly input: unknown; readonly parent?: string }
  /**
   * A fact of a slow tool's call that shows on a live card (ORC-0085), told by the runtime's gate: once with `card`, how the card reads, as the call begins,
   * then once with each `step` its product tells as it works. It may come before the call's `tool.started`.
   */
  | { readonly kind: 'tool.progress'; readonly call: string; readonly card?: ToolCard; readonly step?: ToolStep; readonly result?: ToolResult }
  /** A tool's end; `images` names the pictures it returned, kept as files of the conversation, and `made` what the hub noted it wrote for the conversation while it ran (made.ts). */
  | { readonly kind: 'tool.ended'; readonly call: string; readonly output: string; readonly error: boolean; readonly images?: readonly string[]; readonly made?: readonly MadeThing[] }
  | { readonly kind: 'ask'; readonly ask: string; readonly turn: string; readonly body: Ask }
  | { readonly kind: 'ask.answered'; readonly ask: string; readonly answer: Answer }
  /** An act that reaches other people, held for the person's Send; `tool` is the tool that makes it. */
  | { readonly kind: 'act.held'; readonly act: string; readonly turn: string; readonly tool: string; readonly body: HeldAct }
  | { readonly kind: 'act.settled'; readonly act: string; readonly outcome: ActOutcome; readonly text: string }
  /** Work Sprout offers to hand to an agent of its own, on a card its person starts or puts away (ORC-0069), and how that ended. */
  | { readonly kind: 'offer'; readonly offer: string; readonly turn: string; readonly card: OfferCard }
  | { readonly kind: 'offer.settled'; readonly offer: string; readonly end: OfferEnd }
  /** Sprout changed one of the person's Sprout cards because they asked (VAN-5096): the lines it added and took away, and the version Undo goes back from. */
  /** What an admin has Sprout tell its person, with no turn of its own (VAN-5021 point 19). */
  | { readonly kind: 'note'; readonly id: string; readonly text: string; readonly link?: { readonly label: string; readonly href: string } }
  | { readonly kind: 'tuned'; readonly turn: string; readonly card: string; readonly title: string; readonly version: number; readonly added: readonly string[]; readonly removed: readonly string[] }
  | { readonly kind: 'tuned.undone'; readonly version: number }
  | { readonly kind: 'todos'; readonly turn: string; readonly todos: readonly Todo[] }
  /** What an ended turn rests on and names, kept by the hub once it ends (VANW-151): the things it read or found, each key its words name with its title and page, and the keys among them that wait on the person, whose own cards show under the answer. */
  | { readonly kind: 'turn.things'; readonly turn: string; readonly sources: readonly Source[]; readonly links: Readonly<Record<string, TurnLink>>; readonly asks: readonly string[] }
  /** A subagent or background task, and its end. */
  | { readonly kind: 'task.started'; readonly task: string; readonly description: string; readonly call?: string; readonly background: boolean }
  | { readonly kind: 'task.ended'; readonly task: string; readonly status: 'completed' | 'failed' | 'stopped'; readonly summary: string }
  | { readonly kind: 'compacted'; readonly trigger: 'manual' | 'auto'; readonly before: number; readonly after?: number }
  /** In a chat from when the hub ran chats itself (VAN-5033, retired): the engine copy that ran the turn stopped, or died, and another went on with it (point 7). `stopping`: the copy was told to stop and handed the turn over, so Sprout goes on from where it was. `lost`: the copy died, so Sprout begins the answer again. */
  | { readonly kind: 'turn.moved'; readonly turn: string; readonly why: TurnMove }
  /** The turn neared a limit and still got somewhere, so it goes on with a bigger budget of `usd` and `steps` (ORC-0063 point 6); `costUsd` is what it had spent by then. */
  | { readonly kind: 'turn.grew'; readonly turn: string; readonly usd: number; readonly steps: number; readonly costUsd?: number }
  | {
      readonly kind: 'turn.ended';
      readonly turn: string;
      readonly outcome: TurnOutcome;
      readonly model: string;
      readonly tokens: Tokens;
      readonly costUsd: number;
      readonly ms: number;
      readonly error?: string;
      /** Set when a limit cut the turn short: it is `stopped`, once Sprout said what it did and what is left. */
      readonly limit?: TurnLimit;
      /** When its person's allowance resets, for a turn that reached it (`allowance`). */
      readonly resetsAt?: string;
      /** The hub cut the turn short before it ended by itself, so Resume goes on with it. */
      readonly resumable?: true;
      /** Where Claude Code's session stood at the turn's end, so a person can go back to it. */
      readonly point?: string;
    }
  /** The person asked the hub to resume the turn a limit cut short (cut.ts) at a time, or took that back (null). */
  | { readonly kind: 'resume.set'; readonly turn: string; readonly until: string | null }
  /** The person put away the turn a limit cut short: it waits for them no more. */
  | { readonly kind: 'resume.dropped'; readonly turn: string }
  /** The person went back to before `message`: it and all after it leave the conversation, and the next turn goes on from `point`, or begins a new session at none. */
  | { readonly kind: 'rewound'; readonly message: string; readonly point: string | null }
  /** This conversation was forked from `from` after one of its turns: what came before is a copy, and its first turn goes on from `point` in a session of its own. */
  | { readonly kind: 'forked'; readonly from: string; readonly title: string; readonly point: string }
  | { readonly kind: 'state'; readonly state: ConversationState }
  /** The conversation runs on its person's machine (ORC-0077): `waits` while the hub cannot reach the machine, as when it sleeps, and not once it is back; `why` where the machine is there and says why it takes none. */
  | { readonly kind: 'host'; readonly machine: string; readonly waits: boolean; readonly why?: string }
  /** The conversation opens on its host, `on` (ORC-0077): the shared host's sandbox, or a machine of its person's; null once it is open, or will not open. Its agent has not begun while it opens. */
  | { readonly kind: 'opening'; readonly on: string | null }
  | { readonly kind: 'model'; readonly model: string }
  /** The persona the conversation follows from its next turn (VAN-5046); `fell` when the one it named could not be followed, and why. */
  | { readonly kind: 'persona'; readonly persona: string | null; readonly fell?: PersonaFell }
  /** The level the person picked; null goes back to the model's default. */
  | { readonly kind: 'effort'; readonly effort: Effort | null }
  | { readonly kind: 'titled'; readonly title: string }
  /** The person keeps the conversation in this space from now on, or in none (VAN-5087). */
  | { readonly kind: 'space'; readonly space: { readonly slug: string; readonly name: string } | null }
  /** Claude Code's guess at the person's next message, after `turn` ended well. */
  | { readonly kind: 'suggestion'; readonly turn: string; readonly text: string }
  /** The model's usage limits for Sprout's credential: near one, or out until `resetsAt`. `used` is a fraction of the window. */
  | { readonly kind: 'limits'; readonly status: LimitStatus; readonly window?: string; readonly used?: number; readonly resetsAt?: string };

export type EventKind = EventBody['kind'];
export * from './tool-card-contract.ts';
export * from './place-contract.ts';
export type { ChatMark, ChatStand } from './mark-shape.ts';

/** Why a message waits to be let in (`queue.waiting`). */ export type QueueWait = Extract<EventBody, { kind: 'queue.waiting' }>['why'];

export type ConversationEvent = EventBody & { readonly seq: number; readonly at: string };

/** What the chat sends on a conversation. */
export type Send =
  /**
   * A message, with the page it was written on and the device's time zone, so Sprout knows the day where the person is.
   * With `now`, it does not wait its turn: the answer Sprout is giving stops, and this message is the next one taken. With `fresh`, its turn begins a new session: Sprout no longer sees what was said before it, which stays on the page.
   * `attachments` are files uploaded first, and `points` what a door outside the hub handed in (VAN-5076); with either the words may be empty.
   */
  | { readonly type: 'send'; readonly text: string; readonly page?: PageRef | undefined; readonly zone?: string | undefined; readonly now?: boolean | undefined; readonly fresh?: boolean | undefined; readonly attachments?: readonly SproutAttachment[] | undefined; readonly points?: GoPoints | undefined }
  /** Every comment the person holds on a page (VAN-5068), as one message with their pictures; `note` goes before them. */
  | { readonly type: 'comments'; readonly page: string; readonly note?: string | undefined; readonly zone?: string | undefined }
  /** Stops the answer under way; `force` lets Claude Code go when a stop did not end it. */
  | { readonly type: 'stop' }
  | { readonly type: 'answer'; readonly ask: string; readonly answer: Answer }
  /** The person's click on a held act's card: Send lets that one act through, Cancel drops it. */
  | { readonly type: 'act'; readonly act: string; readonly send: boolean }
  /** The person's click on a card of work (ORC-0069): Start with each line as they left it, or Not now. */
  | { readonly type: 'offer'; readonly offer: string; readonly start: OfferPress | null }
  /** The person picked another voice on a held draft (VAN-5097): its reader moves to that group, the draft is dropped, and Sprout is asked to write it again. */
  | { readonly type: 'voice'; readonly act: string; readonly to: string }
  /** Puts back a Sprout card Sprout changed here for them (VAN-5096), by the version it made. */
  | { readonly type: 'tuned.undo'; readonly version: number }
  /** Goes back to before one of the person's messages: it and all after it leave the conversation, and its words return to the box. */
  | { readonly type: 'rewind'; readonly message: string }
  | { readonly type: 'queue.edit'; readonly id: string; readonly text: string }
  | { readonly type: 'queue.drop'; readonly id: string }
  /** A message that waits goes now: the answer Sprout is giving stops, and this message is the next one taken. */
  | { readonly type: 'queue.now'; readonly id: string }
  /** Goes on with a turn that was cut short (`resumable`), ahead of what waits: the one named, else the last, else the one a limit cut that still waits. */
  | { readonly type: 'resume'; readonly turn?: string | undefined }
  /** Has the hub resume the turn when its person's allowance resets; `on` false takes that back. */
  | { readonly type: 'resume.later'; readonly turn: string; readonly on: boolean }
  /** Puts away the turn a limit cut short. */
  | { readonly type: 'resume.drop'; readonly turn: string }
  | { readonly type: 'model'; readonly model: string }
  /** The persona the conversation follows from its next turn. */
  | { readonly type: 'persona'; readonly persona: string }
  | { readonly type: 'effort'; readonly effort: Effort | null };

/** A conversation as its list and its header show it. */
/** Days a conversation nobody touched stays in its person's list before the hub settles it (VAN-5087). */
export const SETTLE_AFTER_DAYS = 3;

/** Why the hub settled a conversation by itself: nobody touched it for days, its item's work finished, it was its person's for a day that ended, or it builds an item that cannot go on now. */
export type SettledWhy = 'quiet' | 'finished' | 'day' | 'paused';

export interface ConversationSummary {
  readonly id: string;
  readonly title: string;
  readonly state: ConversationState;
  readonly model: string;
  /** The level the person picked; none is the model's default. */
  readonly effort?: Effort;
  /** The persona it follows; none before its first turn names one. */
  readonly persona?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** The last event's place: a reader holding it is up to date. */
  readonly seq: number;
  /** Pinned to the top of the person's list, and its place among the pins: a key that sorts as text. */
  readonly pinnedAt?: string;
  readonly pinKey?: string;
  /** Its place among the conversations nobody pinned, once the person moved it. */
  readonly activeKey?: string;
  /** Put away as done with; a new message brings it back, at `unsettledAt`. */
  readonly settledAt?: string;
  readonly unsettledAt?: string;
  /** Why the hub settled it by itself (VAN-5087); none when its person did. */
  readonly settledWhy?: SettledWhy;
  /** Out of the list until then, from when it was snoozed. */
  readonly snoozedUntil?: string;
  readonly snoozedAt?: string;
  /** The person last looked at it. */
  readonly visitedAt?: string;
  /** The person last wrote in it, and Sprout last ended a turn. */
  readonly sentAt?: string;
  readonly endedAt?: string;
  /** Its state last changed. */
  readonly stateAt?: string;
  /** The conversation it was forked from, or opened beside. */
  readonly forkedFrom?: string;
  /** A side chat: a question off to one side of `forkedFrom`, shown beside it and not in the list. */
  readonly side?: true;
  /** Its person's conversation for this day (YYYY-MM-DD in their zone), where Sprout is their chief of staff; a one-off has none. */
  readonly day?: string;
  /** The machine it runs on, by the name its person gave it, or the shared host (ORC-0077). */
  readonly host: string;
  /** The agent it runs in, as its host names it; one with none is Sprout's own. */
  readonly template?: string;
  /** The item it was opened on and the job it was opened for (VAN-5087); none for one its person started. */
  readonly mark?: ChatMark;
  /** The space of what it was opened on, or the one its person keeps it in (`kept`), once its reader may open that space; the list groups by it. Only a kept one moves. */
  readonly space?: { readonly slug: string; readonly name: string; readonly kept?: true };
}

/**
 * A change to a conversation's title or its place in the list. A key sorts as
 * text: lowercase letters, after an optional leading 0, never ending in a.
 */
export interface ConversationChange {
  readonly title?: string | undefined;
  readonly pinned?: boolean | undefined;
  readonly pinKey?: string | undefined;
  readonly activeKey?: string | null | undefined;
  readonly settled?: boolean | undefined;
  /** A time ahead, or null to wake it. */
  readonly snoozedUntil?: string | null | undefined;
  /** Seen now, or unread again: seen only up to just before Sprout's last answer. */
  readonly visited?: 'now' | 'unread' | undefined;
  /** The space its person keeps it in, by slug, or null for none; refused for a conversation on a thing, which is in that thing's space. */
  readonly space?: string | null | undefined;
}

/**
 * Sprout's tools that show the person something in the conversation, as
 * Claude Code names their calls: words sent while the turn works, and a
 * page it drew. The chat draws each call as what it shows, never as a step.
 */
export const SHOW_TOOLS = { message: 'mcp__sprout__send_to_user', page: 'mcp__sprout__html_render', act: 'mcp__sprout__show_on_page' } as const;
/** The most a sent message, a page, and a page's title may hold, in characters. */
export const SHOW_LIMITS = { message: 4000, page: 200_000, title: 200 } as const;

/** A side chat's title: it shows beside its conversation, never in the list. */
export const SIDE_CHAT_TITLE = 'Side chat';

/** The longest message a person may send, in characters; the chat says so before the hub refuses one. */
export const MESSAGE_MAX_CHARS = 20_000;

const SLASH_COMMAND_PATTERN = /^\/[^\s/]+(?:\s|$)/u;

/**
 * The words a message sends: blank lines around them go, and so do the
 * spaces around one line. A message of several lines keeps its first line's
 * indent, so a pasted fragment of code keeps its shape, unless it is a command.
 */
export function trimMessageText(text: string): string {
  const trimmed = text.replace(/^\s*\n/u, '').trimEnd();
  const body = trimmed.trimStart();
  return trimmed.includes('\n') && !SLASH_COMMAND_PATTERN.test(body) ? trimmed : body;
}

/** The stream's SSE event name; the event's `seq` is its SSE id. */
export const STREAM_EVENT = 'sprout';

/** Where a person finds their conversations by what was said in them: `?q=` the words. */
export const SPROUT_SEARCH_API = '/api/sprout/search';

/** A conversation whose messages hold the words searched for, and the line that holds them. */
export interface ConversationMatch {
  readonly id: string;
  /** Who wrote the line: the person, or Sprout. */
  readonly source: 'user' | 'assistant';
  readonly snippet: string;
}

/** The models a person may pick, as `SproutModels`. */
export const SPROUT_MODELS_API = '/api/sprout/models';

/** The personas a person may pick, as `SproutPersonas` (VAN-5046). */
export const SPROUT_PERSONAS_API = '/api/sprout/personas';

/** The personas open to a person, and the one a new conversation of theirs follows: their default, else the organization's. */
export interface SproutPersonas {
  readonly personas: readonly string[];
  readonly follows: string | null;
  /** What Sprout goes by under each of them that gives it a name of its own. */
  readonly called?: Readonly<Record<string, string>>;
}

/** Sprout's page: the new chat at this address, and a conversation at its id under it. */
export const SPROUT_PAGE = '/sprout';

/** What Sprout's page answers under the frame. */
export interface SproutView {
  /** Whether the hub holds a model credential; with none the page says so and sends nothing. */
  readonly configured: boolean;
  /** How the organization keeps conversations, said to the person in plain words: private, or kept as records with readers named. */
  readonly keeping: string;
  /** The conversation at this address; the new chat has none. */
  readonly conversation?: ConversationSummary;
}

const KINDS: ReadonlySet<string> = new Set<EventKind>([
  'turn.things',
  'sent',
  'queued',
  'queue.edited',
  'queue.dropped',
  'queue.ahead',
  'queue.waiting',
  'turn.started',
  'text',
  'thinking',
  'tool.started',
  'tool.progress',
  'tool.ended',
  'ask',
  'ask.answered',
  'act.held',
  'act.settled',
  'note',
  'offer',
  'offer.settled',
  'tuned',
  'tuned.undone',
  'todos',
  'task.started',
  'task.ended',
  'compacted',
  'turn.moved',
  'turn.grew',
  'turn.ended',
  'resume.set',
  'resume.dropped',
  'rewound',
  'forked',
  'state',
  'host',
  'opening',
  'model',
  'persona',
  'effort',
  'titled',
  'space',
  'about',
  'suggestion',
  'limits',
]);

const LIMIT_STATUSES: readonly string[] = ['allowed', 'allowed_warning', 'rejected'];

type Fields = Readonly<Record<string, unknown>>;

const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (o: Fields, k: string): boolean => typeof o[k] === 'string';
const num = (o: Fields, k: string): boolean => typeof o[k] === 'number' && Number.isFinite(o[k]);
const optStr = (o: Fields, k: string): boolean => o[k] === undefined || str(o, k);

const isPage = isPageRef;

function isTokens(v: unknown): boolean {
  return isObject(v) && num(v, 'input') && num(v, 'output') && num(v, 'cacheRead') && num(v, 'cacheWrite');
}

function isAsk(v: unknown): boolean {
  if (!isObject(v)) return false;
  if (v['kind'] === 'plan') return str(v, 'plan');
  if (v['kind'] === 'secret') return str(v, 'name') && str(v, 'label') && str(v, 'reason') && typeof v['replaces'] === 'boolean';
  if (v['kind'] !== 'question' || !Array.isArray(v['questions'])) return false;
  return v['questions'].every((q: unknown) => isObject(q) && str(q, 'question') && str(q, 'header') && typeof q['multiSelect'] === 'boolean' && Array.isArray(q['options']) && q['options'].every((o: unknown) => isObject(o) && str(o, 'label') && str(o, 'description')));
}

const isAttachments = (v: unknown): boolean => v === undefined || (Array.isArray(v) && v.every((a: unknown) => isObject(a) && str(a, 'id') && str(a, 'name') && str(a, 'mimeType') && num(a, 'size')));

const strings = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === 'string');

function isAnswer(v: unknown): boolean {
  if (!isObject(v)) return false;
  const answers = v['answers'];
  const answersOk = answers === undefined || (isObject(answers) && Object.values(answers).every((a) => typeof a === 'string'));
  return answersOk && (v['allow'] === undefined || typeof v['allow'] === 'boolean') && (v['saved'] === undefined || typeof v['saved'] === 'boolean') && optStr(v, 'note');
}

/** Whether each field an event of its kind needs is there with its type. */
function bodyFits(o: Fields): boolean {
  switch (o['kind']) {
    case 'sent':
    case 'queued':
      return str(o, 'id') && str(o, 'text') && isPage(o['page']) && (o['fresh'] === undefined || o['fresh'] === true) && (o['hub'] === undefined || o['hub'] === true) && (o['kind'] === 'queued' || optStr(o, 'resumes')) && isAttachments(o['attachments']) && (o['points'] === undefined || readPoints(o['points']).ok) && (o['news'] === undefined || isNews(o['news']));
    case 'queue.edited':
      return str(o, 'id') && str(o, 'text');
    case 'queue.dropped':
    case 'queue.ahead':
      return str(o, 'id');
    case 'queue.waiting':
      return str(o, 'id') && ['slots', 'person', 'hosted'].includes(String(o['why']));
    case 'turn.started':
      return str(o, 'turn') && str(o, 'model');
    case 'text':
    case 'thinking':
      return str(o, 'turn') && num(o, 'block') && str(o, 'delta');
    case 'tool.started':
      return str(o, 'turn') && str(o, 'call') && str(o, 'name') && 'input' in o && optStr(o, 'parent');
    case 'tool.progress':
      return str(o, 'call') && (o['card'] === undefined || isToolCard(o['card'])) && (o['step'] === undefined || isToolStep(o['step'])) && (o['result'] === undefined || isToolResult(o['result']));
    case 'tool.ended':
      return str(o, 'call') && str(o, 'output') && typeof o['error'] === 'boolean' && (o['images'] === undefined || strings(o['images'])) && (o['made'] === undefined || (Array.isArray(o['made']) && o['made'].every(isMadeThing)));
    case 'ask':
      return str(o, 'ask') && str(o, 'turn') && isAsk(o['body']);
    case 'ask.answered':
      return str(o, 'ask') && isAnswer(o['answer']);
    case 'act.held':
      return str(o, 'act') && str(o, 'turn') && str(o, 'tool') && isHeld(o['body']);
    case 'act.settled':
      return str(o, 'act') && str(o, 'text') && ['sent', 'cancelled', 'failed'].includes(String(o['outcome']));
    case 'note':
      return str(o, 'id') && str(o, 'text') && (o['link'] === undefined || (isObject(o['link']) && str(o['link'], 'label') && str(o['link'], 'href')));
    case 'offer':
      return str(o, 'offer') && str(o, 'turn') && isOfferCard(o['card']);
    case 'offer.settled':
      return str(o, 'offer') && isOfferEnd(o['end']);
    case 'tuned':
      return str(o, 'turn') && str(o, 'card') && str(o, 'title') && num(o, 'version') && strings(o['added']) && strings(o['removed']);
    case 'tuned.undone':
      return num(o, 'version');
    case 'turn.things':
      return isTurnThings(o);
    case 'todos':
      return str(o, 'turn') && Array.isArray(o['todos']) && o['todos'].every((t: unknown) => isObject(t) && str(t, 'content') && str(t, 'activeForm') && ['pending', 'in_progress', 'completed'].includes(String(t['status'])));
    case 'task.started':
      return str(o, 'task') && str(o, 'description') && optStr(o, 'call') && typeof o['background'] === 'boolean';
    case 'task.ended':
      return str(o, 'task') && str(o, 'summary') && ['completed', 'failed', 'stopped'].includes(String(o['status']));
    case 'compacted':
      return (o['trigger'] === 'manual' || o['trigger'] === 'auto') && num(o, 'before') && (o['after'] === undefined || num(o, 'after'));
    case 'turn.moved':
      return str(o, 'turn') && (o['why'] === 'stopping' || o['why'] === 'lost');
    case 'turn.grew':
      return str(o, 'turn') && num(o, 'usd') && num(o, 'steps') && (o['costUsd'] === undefined || num(o, 'costUsd'));
    case 'turn.ended':
      return str(o, 'turn') && ['done', 'stopped', 'failed'].includes(String(o['outcome'])) && str(o, 'model') && isTokens(o['tokens']) && num(o, 'costUsd') && num(o, 'ms') && optStr(o, 'error') && (o['limit'] === undefined || ['steps', 'cost', 'allowance', 'budget'].includes(String(o['limit']))) && (o['resumable'] === undefined || o['resumable'] === true) && optStr(o, 'point') && optStr(o, 'resetsAt');
    case 'resume.set':
      return str(o, 'turn') && (o['until'] === null || str(o, 'until'));
    case 'resume.dropped':
      return str(o, 'turn');
    case 'rewound':
      return str(o, 'message') && (o['point'] === null || str(o, 'point'));
    case 'forked':
      return str(o, 'from') && str(o, 'title') && str(o, 'point');
    case 'state':
      return ['working', 'waiting', 'done', 'failed'].includes(String(o['state']));
    case 'host':
      return str(o, 'machine') && typeof o['waits'] === 'boolean';
    case 'opening':
      return o['on'] === null || str(o, 'on');
    case 'model':
      return str(o, 'model');
    case 'persona':
      return (o['persona'] === null || str(o, 'persona')) && (o['fell'] === undefined || (isObject(o['fell']) && str(o['fell'], 'from') && ['off', 'closed', 'gone'].includes(String(o['fell']['why']))));
    case 'effort':
      return o['effort'] === null || (EFFORTS as readonly unknown[]).includes(o['effort']);
    case 'titled':
      return str(o, 'title');
    case 'space':
      return o['space'] === null || (isObject(o['space']) && str(o['space'], 'slug') && str(o['space'], 'name'));
    case 'suggestion':
      return str(o, 'turn') && str(o, 'text');
    case 'limits':
      return LIMIT_STATUSES.includes(String(o['status'])) && optStr(o, 'window') && (o['used'] === undefined || num(o, 'used')) && optStr(o, 'resetsAt');
    case 'about':
      return isObject(o['about']) && str(o['about'], 'href') && str(o['about'], 'title') && str(o['about'], 'text');
    default:
      return false;
  }
}

/** Reads one event off the stream; anything that is not one, whole, answers undefined. */
export function parseEvent(text: string): ConversationEvent | undefined {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(v) || !num(v, 'seq') || !str(v, 'at') || !KINDS.has(String(v['kind'])) || !bodyFits(v)) return undefined;
  return v as ConversationEvent;
}
