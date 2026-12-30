/**
 * What a conversation opened on an item says of itself in its person's
 * list (VAN-5087): the job it was opened for, the item, and where the two
 * stand. The hub reads it with the list (marks.ts); nothing stores it.
 */

/** Where an open step's conversation at rest stands, and so what goes on with it. */
export type ChatStand =
  /** Sprout asked its person something, here or on the item, and goes on from the answer. */
  | { readonly kind: 'answer' }
  /** Only its person's own press on the item ends the step. */
  | { readonly kind: 'approval' }
  /** It stopped before the step was over: what the item still needs, where the hub can say it, and whether that is someone else's to give. */
  | { readonly kind: 'paused'; readonly needs?: string; readonly theirs?: true };

/** One piece of work a chat started, an item, as its person's list says it (started-work.ts). */
export interface ChatWork {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** It waits on the reader's answer or step, or on their yes; it is worked now; it goes on without them; or it finished since they last looked. */
  readonly stand: 'answer' | 'approval' | 'working' | 'waiting' | 'done';
  /** Since when. */
  readonly at: string;
}

/** An agent a chat's card started, a builder, as the chat's Lineage says it (builders.ts): every one, long finished ones too. */
export interface ChatBuilder {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** Where its item stands: as a chat's work does, or paused with nobody on it, or put away unfinished. */
  readonly stand: ChatWork['stand'] | 'paused' | 'aside';
  readonly at: string;
  /** Its own conversation, while there is one. */
  readonly chat?: string;
  /** How long its ended turns worked, in milliseconds. */
  readonly worked?: number;
  /** When the turn it is on began. */
  readonly turnAt?: string;
}

export interface ChatMark {
  /** The item, by its key, title, and page. */
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** What it does with the item: works it, from a step's button or Start, or reads a plan again. None for one that only asks about it. */
  readonly works?: 'step' | 'start' | 'refresh';
  /** The job it was opened for: the step's own name, or Building. */
  readonly tag?: string;
  /** The step ends as this is approved: a work item's design, or a plan. */
  readonly approves?: 'design' | 'plan';
  /** Only on an open step's conversation, unsettled and at rest. */
  readonly stand?: ChatStand;
  /** The work it was opened for is over: when, and the state its item stands in now. */
  readonly finished?: { readonly at: string; readonly now: string };
  /** When the hub deletes it: settled, with its work over. */
  readonly goesAt?: string;
}
