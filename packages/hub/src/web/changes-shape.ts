/**
 * The shape of the Changes room (VAN-5048 point 4), apart from the reads
 * that fill it, so the app draws it without the hub's server code. It
 * imports nothing.
 */

/** The act that puts back what an act changed, and what it puts back, said before it runs. */
export interface Undo {
  readonly label: string;
  readonly method: 'POST' | 'PUT' | 'DELETE';
  readonly url: string;
  readonly puts: string;
  /** Only a Platform admin runs it. */
  readonly platform?: true;
}

/** One act by a person, as a sentence: who, what they did, and to what. */
export interface Act {
  readonly id: string;
  readonly at: string;
  /** The time of day, in the estate's zone. */
  readonly clock: string;
  readonly who: string;
  /** The agent or token the person acted through, when not by hand. */
  readonly via?: string;
  readonly verb: string;
  readonly target?: string;
  readonly undo?: Undo;
}

/** The acts of one machine source in one hour, as one line. */
export interface Fold {
  readonly at: string;
  /** The hour, in the estate's zone. */
  readonly hour: string;
  readonly source: string;
  readonly verb: string;
  readonly n: number;
  readonly failed: number;
}

/** A day's acts, newest first. */
export interface Day<T> {
  readonly day: string;
  readonly label: string;
  readonly rows: readonly T[];
}

export interface Opt {
  readonly value: string;
  readonly label: string;
}

export interface ChangesFilter {
  readonly who?: string;
  readonly kind?: string;
  readonly workspace?: string;
  /** One day, YYYY-MM-DD in the estate's zone; the last week when left out. */
  readonly day?: string;
}

export interface ChangesModel {
  readonly filter: ChangesFilter;
  readonly options: {
    readonly who: readonly Opt[];
    readonly kind: readonly Opt[];
    readonly workspace: readonly Opt[];
  };
  /** What the window covers, in words: a day, or the last week. */
  readonly window: string;
  readonly people: readonly Day<Act>[];
  readonly machines: readonly Day<Fold>[];
  /** More acts by people matched than the room lists. */
  readonly more: boolean;
}
