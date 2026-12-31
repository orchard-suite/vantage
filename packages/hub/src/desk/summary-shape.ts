/**
 * What Summarize with Sprout shows on an item's page, and Explain with Sprout
 * on an approval, as the hub answers it and the page draws it. This file imports nothing, so the app reads it too.
 */

/** Words with the other work they name, each as a link by its title. */
export type Said = readonly (string | { readonly title: string; readonly url: string })[];

/** The parts Sprout writes, the same for everyone who sees the same facts. What the reader does is the hub's own to say (web/item-todo.ts). */
export interface SummaryText {
  /** The story in one paragraph: where the work came from, how it fits what it is part of, what changed since, and where it is. */
  readonly lead: Said;
  /** What whoever asked its open question recommends, and what each answer leads to; absent when nobody recommends anything. */
  readonly pick?: Said;
  readonly stands: Said;
  /** What holds it up; absent when nothing does. */
  readonly way?: Said;
}

/** Where the words on one thing stand for one reader: written, being written, failed, or none that is still true. */
export interface Words<T> {
  readonly said?: T;
  /** When they were written. */
  readonly at?: string;
  /** Sprout is writing them: what the page asks again by. */
  readonly ask?: string;
  readonly failed?: true;
}

export type Summary = Words<SummaryText>;

/** What Explain with Sprout says of an approval: the story, and what a yes and a no each lead to. Neither is ever a recommendation. */
export type ApprovalText = Pick<SummaryText, 'lead'> & Required<Pick<SummaryText, 'pick'>>;
export type ApprovalWords = Words<ApprovalText> & {
  /** Where the reader asks Sprout more about this approval, in Vantage. */
  readonly more?: string;
};
