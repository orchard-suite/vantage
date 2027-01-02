/** What a request that needs a look says of itself (VAN-3163), in words every surface shares: the hub, its text, and the app. */

/** How a person reads the fact. */
export const LOOK_TEXT = 'Needs a look';

/** A label a request's type asks, by its name and as people read it. */
export interface Blank {
  readonly name: string;
  readonly title: string;
}

/** A request's blanks as its text says them, each with the label that fills it. */
export const lookText = (blanks: readonly Blank[]): string => `blank: ${blanks.map((b) => (b.title.toLowerCase() === b.name ? b.name : `${b.name} (${b.title})`)).join(', ')}`;
