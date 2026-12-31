/**
 * What the list engine draws (VAN-5017): rows of any kind as a source
 * describes them, and the display that says how. A source owns its data and
 * its words: each row brings its ring, its title, a cell per property, and
 * the group it falls in under each grouping. The engine owns the layout of
 * every view (the app's list views), so a list, a board, and a table look
 * and behave the same whatever they hold. Every part is data, never HTML,
 * so the page in the browser draws it. Pure.
 */
import type { RowFact } from '../../tracking/row-facts.ts';
import type { RoadmapLook } from '@vantage/model';
import type { ItemState } from '../../tracking/state.ts';
import type { Prose } from '../desk-stage-model.ts';
import type { Choice, DisplayOptions, MountedView, ViewId } from './display.ts';
import type { Parts } from '../../tracking/goal-parts.ts';
import type { PaceMark, Past } from '../../tracking/goal-pace.ts';
import type { AgentShown } from '../../auth/agent-shown.ts';
import type { Look } from '../../tracking/look.ts';

/** A ring's class: the state class of an item. */
export type RowClass = ItemState['class'];

/** A mark beside a group's name or as a card's face: a ring, a person, an agent, or nobody. */
export type Mark =
  | { readonly kind: 'ring'; readonly cls: RowClass }
  | { readonly kind: 'person'; readonly who: string }
  | { readonly kind: 'agent'; readonly shown: AgentShown; readonly live: boolean }
  | { readonly kind: 'nobody' };

/** One property's cell on a row, a card, or a table. */
export type Cell =
  /** Words in a quiet cell: a size, a label's value, a day. `icon` leads it; `hue` leads it with a dot of a group's own color, the same for every row of the group. */
  | { readonly kind: 'text'; readonly text: string; readonly tone?: 'size' | 'tag' | 'late' | 'ask'; readonly title?: string; readonly icon?: 'clock'; readonly hue?: Hue }
  /** A person's face and name; `href` makes the name a link, to the list narrowed to them; `you` names the reader "You", as the day's sentence does. */
  | { readonly kind: 'person'; readonly who: string; readonly href?: string; readonly you?: true }
  /** An agent's face and name; live while it beats. */
  | { readonly kind: 'agent'; readonly shown: AgentShown; readonly live: boolean }
  /** Nobody, with its empty face. */
  | { readonly kind: 'nobody' }
  /** A face alone, for a dense row or a card. */
  | { readonly kind: 'face'; readonly mark: Mark }
  /** A pill for a date that needs a look: overdue, due soon. */
  | { readonly kind: 'pill'; readonly tone: 'bad' | 'warn'; readonly text: string; readonly title: string }
  /** A key chip. */
  | { readonly kind: 'key'; readonly key: string }
  /** What it waits on, flagged. */
  | { readonly kind: 'waits'; readonly keys: readonly string[] }
  /** The work behind it (tracking/work-behind.ts): the ring of where that work stands, the piece it names first, and its state in words. */
  | { readonly kind: 'work'; readonly cls: RowClass; readonly key?: string; readonly href?: string; readonly text: string; readonly title: string }
  /**
   * What a person does next about a row of work (VAN-5084): start it, with how many it frees; what it comes after,
   * each an item by its key or words; who is on it, with the way into their conversation; or the order it is in line in.
   */
  | { readonly kind: 'next'; readonly start?: { readonly key: string; readonly api: string; /** The press asks for a yes. */ readonly asks?: true }; readonly frees?: number; readonly after?: readonly { readonly text: string; readonly href?: string; readonly title?: string }[]; readonly day?: string; readonly on?: Mark; readonly talk?: string; /** It is started and in line: the page of the plan or the item above it that started it. */ readonly line?: { readonly href: string; readonly key: string; readonly title: string } }
  /** A goal's progress (VAN-5054): one bar in two shades, attributed then attested, in its status's color, with a tick where its own pace stands; `past` is its measure, when it has gone past its target: the share it reached, over 1, and in words. */
  | { readonly kind: 'progress'; readonly parts: Parts; readonly pace?: PaceMark; readonly label: string; readonly past?: Past }
  /** The one act a row asks of the reader, as a button that opens where it is done: Answer, Approve. */
  | { readonly kind: 'act'; readonly text: string; readonly href: string; readonly primary?: true };

/** A group's color, from the path palette: one a status never uses. */
export const HUES = ['blue', 'violet', 'teal', 'pink', 'slate'] as const;
export type Hue = (typeof HUES)[number];

/** The same hue for the same id, every time. */
export function hueOf(id: string): Hue {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length]!;
}

/** A short badge at a row's front in place of its ring: a goal's shape, O or KR, in its shape's own color. */
export interface RowBadge {
  readonly text: string;
  /** The badge's whole word, for its hover and a reader that cannot see it. */
  readonly title: string;
  readonly tone: 'violet' | 'amber';
}

/** A small pill after a row's title, with its whole words on hover. */
export interface RowTag {
  readonly text: string;
  readonly title: string;
}

/** The quiet line under a row's title. */
export type RowSub =
  /** An agent at work on it: its step, how long it has run, and what it has cost. */
  | { readonly kind: 'working'; readonly step: string; readonly took: string; readonly spend?: string }
  /** The run on it, in words, live. */
  | { readonly kind: 'run'; readonly text: string }
  | { readonly kind: 'text'; readonly text: string };

/** One row: a thing the list shows. */
export interface ListRow {
  readonly key: string;
  readonly title: string;
  /** Its page; the peek draws it. */
  readonly href: string;
  /** Its ring. */
  readonly cls: RowClass;
  /** What its ring adds to its class: building or paused, certified or on someone's word (tracking/look.ts). */
  readonly look?: Look;
  /** A badge drawn in place of its ring. */
  readonly badge?: RowBadge;
  /** A pill after its title. */
  readonly tag?: RowTag;
  /** The tree draws it a shade stronger, as an Objective above its Key Results. */
  readonly strong?: boolean;
  /** Its key chip's hover card line: its state in words. */
  readonly line: string;
  readonly sub?: RowSub;
  /** Each property's cell, by property id; a property with no cell shows nothing. */
  readonly cells: Readonly<Record<string, Cell>>;
  /** A shorter cell for a dense row or a card, by property id: a face alone where the table writes the name. */
  readonly brief?: Readonly<Record<string, Cell>>;
  /** The group it falls in under each grouping, by grouping id. */
  readonly groups: Readonly<Record<string, string>>;
  /** Its parent's key, for the tree. */
  readonly parent?: string;
  /** It is done or set aside: drawn quieter. */
  readonly quiet?: boolean;
  /** It is open, so a person who may order the list can drag it to its place. */
  readonly movable?: boolean;
  /** The reader may not open its page: the row opens no peek, and its key is words, not a link. */
  readonly closed?: boolean;
  /** It is not an item (a document's upkeep, a challenge), so no act on picked rows reaches it: it draws no box where the list picks. */
  readonly unpicked?: boolean;
  /** What the item is, in a word, as a chip after its key: an epic, a story, a bug (VAN-3211). */
  readonly type?: RowFact['type'];
  /** The one thing about it that changes what a person does with it: it is an epic, it sits in a plan, or someone is on it. */
  readonly flag?: RowFlag;
  /** A line under its title that every size shows: how many of an epic's parts are open. */
  readonly note?: string;
  /** What the Plan menu reads to ask about it before it writes: an epic's parts, the plan it sits in, a kind no plan holds. */
  readonly fit?: Pick<RowFact, 'epic' | 'plan' | 'never'>;
}

/** A row's flag: its kind sets its color, its words say it. */
export interface RowFlag {
  readonly kind: 'epic' | 'planned' | 'busy';
  readonly text: string;
  readonly title?: string;
}

/** One group a grouping makes: a column on a board, a section of a list. */
export interface Group {
  readonly id: string;
  readonly text: string;
  readonly mark?: Mark;
  /** How many rows it holds in all, when that is more than the list shows. */
  readonly count?: number;
  /** Its limit on work in flight, and how many items of the kind are in it now, whatever the list narrows to (VAN-3043). */
  readonly limit?: { readonly most: number; readonly now: number };
  /** A line under its head: what its column shows. */
  readonly note?: string;
  /** A short fact at the head's right, in the accent: how many of its rows an agent holds. */
  readonly aside?: string;
  /** Dropping a row here changes the row: the call the page makes, or the calls, for a cell of a column and a lane. */
  readonly drop?: Drop | readonly Drop[];
  /** A set-aside group: a board folds it to a narrow strip, and a list shows its head alone until a press opens it. */
  readonly folded?: boolean;
  /** Its name is a pill in one of the item card's looks (VAN-5084): where the work in it stands. */
  readonly pill?: 'ready' | 'blocked' | 'work' | 'ask' | 'plain' | 'done';
  /** Its head shows with no rows: an empty group that still answers a question, such as nothing is in progress. */
  readonly kept?: true;
  /** Where the rest of it is, when the list shows only part of it. */
  readonly more?: { readonly text: string; readonly href: string };
  /** What the group holds, in one sentence a head reads out, its names links that narrow the list (VAN-5073). */
  readonly say?: readonly SayPart[];
  /** A small word before its name, in capitals: Feature. */
  readonly label?: string;
  /** The heading it sits under with the groups beside it, drawn once above the first of them: a domain over its features (VAN-3211). */
  readonly under?: { readonly id: string; readonly text: string; readonly label?: string; readonly note?: string; readonly count?: number };
  /** A link at its head's right, to the page the group stands for: Open sprint. */
  readonly open?: { readonly text: string; readonly href: string };
  /** Its name in the color of the reader's own move. */
  readonly tone?: 'you';
  /** It lists its first rows, and folds the rest under a press that says what they are. */
  readonly cap?: { readonly n: number; readonly text: string };
  /** A pill beside its name: a feature's status. */
  readonly chip?: GroupChip;
  /** Its head draws no count: its note says how many. */
  readonly bare?: true;
  /** What its head opens: a card of facts about what the group stands for. */
  readonly card?: GroupCard;
}

/** A pill on a group's head or card, in one of the kit's pill tones. */
export interface GroupChip {
  readonly text: string;
  readonly tone: 'ok' | 'info' | 'warn' | '';
}

/** A card a group's head opens: a title, its facts, where they come from, and a link to where they live. */
export interface GroupCard {
  readonly label?: string;
  readonly title: string;
  readonly chip?: GroupChip;
  /** A word at the card's right: what it sits in. */
  readonly aside?: string;
  /** Each fact as a name and its words; a fact may list short values as chips, or be a key in a fixed face. */
  readonly facts: readonly { readonly k: string; readonly v: string; readonly mono?: boolean; readonly chips?: readonly string[] }[];
  /** Where the facts come from, in a line. */
  readonly source?: string;
  readonly href?: string;
  readonly hrefText?: string;
}

/** A piece of a group's sentence: words, or words that link. */
export interface SayPart {
  readonly text: string;
  readonly href?: string;
  /** Words it hands Sprout's open conversation, for the reader to send, in place of a link. */
  readonly ask?: string;
}

/** What a drop asks the hub for: a move to a state, for rows of one kind where the board shows several, or a label set to a value (empty clears it). `asks` marks a state some move into asks for values, so the page reads what to ask before it moves a row there. */
export type Drop = { readonly move: string; readonly kind?: string; readonly asks?: true } | { readonly label: string; readonly value: string };

/** A drop on a state of a kind, marked where a move into that state asks for values. */
export const moveDrop = (def: { readonly moves: readonly { readonly to: string; readonly form?: readonly string[] | undefined; readonly needs?: readonly string[] | undefined }[] }, to: string, kind?: string): Drop => ({ move: to, ...(kind ? { kind } : {}), ...(def.moves.some((m) => m.to === to && (m.form || m.needs?.length)) ? { asks: true as const } : {}) });

/** A grouping: its groups in order, every one the source can name, empty ones too. */
export interface Grouping extends Choice {
  readonly groups: readonly Group[];
}

/** A property a row can show: a column of the table, a chip on a row or card. */
export interface Prop extends Choice {
  /** The table's column width, as a grid track. */
  readonly track?: string;
  /** Its column's head in the tree, where that says more than its name. */
  readonly head?: string;
  /** Its column's width in a one-line tree, where that differs from the table's. */
  readonly line?: string;
}

/** Where the roadmap surface mounts, for a view the engine does not lay out itself: the kind, what it draws (VAN-3125), the filters, and the live stream. */
export interface RoadmapMount {
  readonly kind: string;
  readonly title: string;
  /** What it opens on: the Schedule, Ranked, the timeline of initiatives, one initiative's path, the flow of waits, or its lanes; on Orchestrate, the running plan, which the page draws itself. */
  readonly look: RoadmapLook | 'plan';
  /** With no kind, the space whose programs the Schedule draws (VAN-3166). */
  readonly space?: string;
  /** The initiative a path follows. */
  readonly toward?: string;
  readonly query: Readonly<Record<string, string>>;
  readonly events?: string;
  /** Rows carry a box for the acts on many. */
  readonly pick: boolean;
  /** A view of a list (VAN-3168): the list's own tabs switch the look, so the surface shows no switch, and the address keeps no look of its own. */
  readonly view?: true;
  /** A space's map in place of a kind's roadmap (VAN-3126): its space and mode. */
  readonly map?: { readonly space: string; readonly mode: string };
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
  /** The display's order is one a drag writes: only a list in its hand order takes one. */
  readonly ranked: boolean;
  /** What draws the timeline and the path: the roadmap surface. */
  readonly mount?: Readonly<Partial<Record<MountedView, RoadmapMount>>>;
  /** What the list says when nothing matches. */
  readonly empty: Prose;
  /** What the list says of the rest when it shows a page, and where the rest is when a link reads it. */
  readonly more?: string;
  readonly moreHref?: string;
  /** Properties the query already fixes, which every row would repeat: the rows leave them out. */
  readonly fixed?: readonly string[];
  /**
   * The tree lays its top rows out in this grouping's groups, each after the
   * first under its name; absent, it is one tree. `line` keeps every row to
   * one line, each value in its own column, so the eye runs down a column
   * across the whole set: where the columns have no room the tree scrolls
   * sideways, and only on a phone does a row stack. `head` names the title
   * column.
   */
  readonly tree?: { readonly group: string; readonly line?: boolean; readonly head?: string };
}

/** The cells a list row draws, each in the grid column of its own name (look.ts); each property shown then takes a column of its own after the title. */
export const ROW_CELLS = ['pick', 'mark', 'key', 'type', 'title', 'flag'] as const;

/** The rows of each group of a grouping, in the grouping's order; a grouping of none is one group of all. */
export function grouped(rows: readonly ListRow[], g: Grouping | undefined): { group: Group; rows: ListRow[] }[] {
  if (!g) return [{ group: { id: 'all', text: 'All' }, rows: [...rows] }];
  const by = new Map<string, ListRow[]>(g.groups.map((x) => [x.id, []]));
  for (const r of rows) {
    const id = r.groups[g.id] ?? '';
    if (!by.has(id)) by.set(id, []);
    by.get(id)!.push(r);
  }
  const known = new Map(g.groups.map((x) => [x.id, x]));
  return [...by].map(([id, rs]) => ({ group: known.get(id) ?? { id, text: id || 'None' }, rows: rs }));
}
