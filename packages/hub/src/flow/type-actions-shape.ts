/** What a kind's flow page shows of the action that fulfils each type of request (VAN-3163 point 6), apart from the reads, so the app draws it. */

/** The event a binding names in Orrery. The hub asks for the run itself, in the person's name, so this event is never put on the broker. */
export const ACCEPTED = 'vantage.request.accept';

/** An action as the page names it, with its page in Orrery. */
export interface TypeAction {
  readonly id: string;
  readonly title: string;
  readonly href?: string;
}

/** One type of request that an action fulfils, on its kind's page. */
export interface TypeRow {
  readonly name: string;
  readonly title: string;
  readonly hint?: string;
  /** Who owns a new one, as its kind names them. */
  readonly owner?: string;
  /** The actions bound to it: one is right, none or several stops an accept. */
  readonly bound: readonly TypeAction[];
  /** The reader owns the type or leads its space, so they choose its action. */
  readonly edits: boolean;
}

export interface RequestTypes {
  /** The kind's address. */
  readonly address: string;
  readonly types: readonly TypeRow[];
  /** The actions the reader may bind: those Orrery lets them run. */
  readonly offered: readonly { readonly id: string; readonly title: string }[];
  /** Why Orrery gave no answer, when it did not. */
  readonly error?: string;
}
