/** The shape of a set of requests that share one need (request-set.ts), pure so the Inbox in the browser reads it. */

/** The value of a request's work that files new work, before the type it is filed as. */
export const NEW_WORK = 'new:';

/** The set a suggestion is part of. */
export interface RequestSet {
  readonly id: string;
  /** What they share, said once for all of them. */
  readonly need: string;
  /** The one piece of work for all of them: an item's key, `ticket:<connector>#<key>`, or `new:<type>` for work filed when the set is sent; none when no request of it is accepted. */
  readonly work?: string;
  /** The title of that work, when it is new. */
  readonly title?: string;
}
