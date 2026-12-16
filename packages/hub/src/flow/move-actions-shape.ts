/** What the flow editor shows of the Orrery actions a kind's moves start (VAN-3064), apart from the reads, so the app draws it. */

/** The event a move puts on the broker. */
export const MOVED = 'vantage.item.moved';

/** One action a move starts, as the editor shows it. */
export interface MoveAction {
  readonly id: string;
  readonly title: string;
  /** Its page in Orrery. */
  readonly href?: string;
}

/** What the editor shows of the actions: those each move starts, by `from>to`, and those the reader may attach. */
export interface MoveActions {
  readonly byMove: Readonly<Record<string, readonly MoveAction[]>>;
  readonly offered: readonly { readonly id: string; readonly title: string }[];
  /** Why Orrery gave no answer, when it did not. */
  readonly error?: string;
}

export const moveKey = (from: string, to: string): string => `${from}>${to}`;
