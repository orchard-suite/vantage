/**
 * What the list engine draws (VAN-5017): rows of any kind (items, records,
 * documents, standards, runs) as a source describes them, and the display
 * that says how. A source owns its data and its words: each row brings its
 * mark, its title, its cells already drawn, and the group it falls in under
 * each grouping. The engine owns the layout of every view, so a list, a
 * board, and a table look and behave the same whatever they hold.
 */
import type { Choice, DisplayOptions, ViewId } from './display.ts';

/** One row: a thing the list shows. */
export interface ListRow {
  readonly key: string;
  readonly title: string;
  /** Its page; the peek loads it with ?pane=1. */
  readonly href: string;
  /** Its mark, drawn: a ring, a seal, a face. */
  readonly mark: string;
  /** Its key, drawn as a key chip. */
  readonly chip: string;
  /** One quiet line under the title, drawn: the step an agent is on, what it waits on. */
  readonly sub?: string;
  /** Each property's cell, drawn, by property id; a property with no cell shows nothing. */
  readonly cells: Readonly<Record<string, string>>;
  /** A shorter cell for a dense row or a card, by property id: a face alone where the table writes the name. */
  readonly brief?: Readonly<Record<string, string>>;
  /** The group it falls in under each grouping, by grouping id. */
  readonly groups: Readonly<Record<string, string>>;
  /** Its parent's key, for the tree. */
  readonly parent?: string;
  /** It is done or set aside: drawn quieter. */
  readonly quiet?: boolean;
  /** It is open, so a person who may order the list can drag it to its place. */
  readonly movable?: boolean;
}

/** One group a grouping makes: a column on a board, a section of a list. */
export interface Group {
  readonly id: string;
  readonly text: string;
  /** Its mark, drawn. */
  readonly mark?: string;
  /** How many rows it holds in all, when that is more than the list shows. */
  readonly count?: number;
  /** Its limit on work in flight, and how many items of the kind are in it now, whatever the list narrows to (VAN-3043). */
  readonly limit?: { readonly most: number; readonly now: number };
  /** A line under its head: what its column shows, as a query. */
  readonly note?: string;
  /** Dropping a row here changes the row: the call the page makes, or the calls, for a cell of a column and a lane. */
  readonly drop?: Drop | readonly Drop[];
  /** A set-aside group: a board folds it to a narrow strip. */
  readonly folded?: boolean;
  /** Where the rest of it is, when the list shows only part of it. */
  readonly more?: { readonly text: string; readonly href: string };
}

/** What a drop asks the hub for: a move to a state, or a label set to a value (empty clears it). */
export type Drop = { readonly move: string } | { readonly label: string; readonly value: string };

/** A grouping: its groups in order, every one the source can name, empty ones too. */
export interface Grouping extends Choice {
  readonly groups: readonly Group[];
}

/** A property a row can show: a column of the table, a chip on a row or card. */
export interface Prop extends Choice {
  /** The table's column width, as a grid track. */
  readonly track?: string;
}

/** Everything a list hands the engine. */
export interface ListSource {
  /** What the views are of, for screen readers: "Views of BCN". */
  readonly label: string;
  readonly rows: readonly ListRow[];
  /** How many match in all; more than rows when the list shows a page. */
  readonly total: number;
  readonly props: readonly Prop[];
  readonly groupings: readonly Grouping[];
  readonly options: DisplayOptions;
  /** The person may put rows in order and drop them on a group. */
  readonly author: boolean;
  /** Rows carry a box for the acts on many. */
  readonly pick: boolean;
  /** A board's cells make an item of this kind in place, with the cell's values (VAN-3043); absent where the reader may not write. */
  readonly add?: { readonly kind: string; readonly start: string };
  /** The order a drag writes: only a list in its hand order takes one. */
  readonly ranked: (order: string) => boolean;
  /** What draws a view the engine does not lay out itself: the timeline and the path. */
  readonly mount?: (view: ViewId) => string;
  /** What the list says when nothing matches, as HTML. */
  readonly empty: string;
  /** Where the rest is when the list shows a page: a sentence, as HTML. */
  readonly more?: string;
}
