/**
 * The home page when there is no Desk yet (VAN-5017): the Welcome a first
 * run meets, with the mission and its starting moves, and the bare start
 * page with the examples to copy. Pure, so the page in the browser reads it.
 */

/** The Welcome: the reader's own space for its moves, until they skip it or have a team space. */
export interface WelcomeModel {
  /** The reader's personal space, where an import or a diagram lands. */
  readonly own?: string;
}

/** One example the start page offers to copy. */
export interface Example {
  readonly id: string;
  readonly title: string;
  readonly blurb: string;
  readonly views: number;
}

/** The start page: nothing here yet, the ways to begin, and the examples. */
export interface StartModel {
  /** The space the reader writes first: their own, else the first they author. */
  readonly own?: string;
  readonly examples: readonly Example[];
}
