/**
 * A conversation as its person's list holds it, and what they may change of
 * it there. The list and the conversation's header read the same one.
 */
import type { ConversationState, Effort } from './contract.ts';
import type { ChatMark, ChatWork } from './mark-shape.ts';

/** Days a conversation nobody touched stays in its person's list before the hub settles it (VAN-5087). */
export const SETTLE_AFTER_DAYS = 3;

/** Why the hub settled a conversation by itself: nobody touched it for days, its item's work finished, it was its person's for a day that ended, or it builds an item that cannot go on now. */
export type SettledWhy = 'quiet' | 'finished' | 'day' | 'paused';

/** A conversation as its list and its header show it. */
export interface ConversationSummary {
  readonly id: string;
  readonly title: string;
  readonly state: ConversationState;
  /** The model the person picked, as the list of models names it; empty for none. */
  readonly model: string;
  /** The model its last turn ran on, by its exact id; none before its first. */
  readonly ran?: string;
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
  /** The work its person started from it that is open, or finished since they looked, the most pressing first (ORC-0069 point 8); none for a settled one. */
  readonly work?: readonly ChatWork[];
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
