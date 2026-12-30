/**
 * What Summarize with Sprout shows on an item's page, as the hub answers it
 * and the page draws it. This file imports nothing, so the app reads it too.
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

/** Where an item's summary stands for one reader: written, being written, failed, or none that is still true. */
export interface Summary {
  readonly said?: SummaryText;
  /** When it was written. */
  readonly at?: string;
  /** Sprout is writing it: what the page asks again by. */
  readonly ask?: string;
  readonly failed?: true;
}
