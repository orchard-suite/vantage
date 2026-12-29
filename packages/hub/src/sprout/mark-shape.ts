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

export interface ChatMark {
  /** The item, by its key, title, and page. */
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** How it works the item: a step's button, or Start. None for one that only asks about it. */
  readonly works?: 'step' | 'start';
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
