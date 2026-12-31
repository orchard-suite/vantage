/**
 * What a page of the Sprout section is made of (VAN-5021 point 19): a head,
 * then blocks, each of a few plain parts. Every page is built on the hub
 * from these, so one drawing in the app and one text for an agent hold all
 * of them, and a page can never show a person's words by accident: a part
 * takes only what its builder counted. Types alone.
 */
import type { Answers } from '../../cards/fields.ts';
import type { OrgCard } from '../../cards/org.ts';
import type { RoomPart } from './blocks-room.ts';

/** How a mark reads: well, slow or waiting, in trouble, or quiet. */
export type Tone = 'ok' | 'warn' | 'bad' | 'quiet' | 'info';

export type Field =
  | { readonly kind: 'text'; readonly id: string; readonly label: string; readonly value?: string; readonly rows?: number; readonly hint?: string; readonly max?: number; readonly needed?: true }
  | { readonly kind: 'number'; readonly id: string; readonly label: string; readonly value?: number; readonly min?: number; readonly max?: number; readonly step?: number; readonly unit?: string; /** Left empty is no limit, kept as null. */ readonly none?: true; /** What an empty box says, in place of No limit. */ readonly hint?: string }
  | { readonly kind: 'date'; readonly id: string; readonly label: string; readonly value?: string }
  | { readonly kind: 'choice'; readonly id: string; readonly label: string; readonly value: string; readonly options: readonly (readonly [string, string])[] }
  | { readonly kind: 'switch'; readonly id: string; readonly label: string; readonly value: boolean; readonly says?: string }
  /** Lines of text, one to a line, kept as a list. */
  | { readonly kind: 'lines'; readonly id: string; readonly label: string; readonly value: readonly string[]; readonly rows?: number; readonly hint?: string }
  /** One person, found by name in the page's own list. */
  | { readonly kind: 'person'; readonly id: string; readonly label: string; readonly hint: string }
  /** Teams, people, waves, and spaces, picked from the page's own list of them. */
  | { readonly kind: 'who'; readonly id: string; readonly label: string; readonly value: readonly Who[]; readonly from: readonly WhoKind[]; /** What it says while nobody is picked. */ readonly none: string };

export interface Who {
  readonly ref: string;
  readonly name: string;
}
export type WhoKind = 'wave' | 'team' | 'person' | 'space';
/** Everyone a page's forms may pick, once for the page. */
export type Roster = Partial<Readonly<Record<WhoKind, readonly Who[]>>>;

/** A short form that opens under the part whose button it is, and makes one call. */
export interface Form {
  readonly says?: string;
  readonly method: 'POST' | 'PUT' | 'PATCH';
  readonly url: string;
  /** What the call sends beside the fields. */
  readonly base?: Readonly<Record<string, unknown>>;
  /** The key the fields go under; none is the body itself. */
  readonly into?: string;
  readonly fields: readonly Field[];
  readonly save: string;
  /** Said once it is done; none reads the page again and says nothing. */
  readonly done?: string;
  /** Takes the thing away, beside Save. */
  readonly remove?: Call;
}

/** One call a button makes. */
export interface Call {
  readonly label: string;
  readonly method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly url: string;
  readonly body?: unknown;
  /** Asked before it is made. */
  readonly confirm?: string;
  readonly done?: string;
}

export type Act =
  | { readonly kind: 'link'; readonly label: string; readonly href: string; readonly main?: true; readonly quiet?: true }
  | (Call & { readonly kind: 'call'; readonly main?: true; readonly quiet?: true })
  | { readonly kind: 'form'; readonly label: string; readonly form: Form; readonly main?: true }
  /** Opens a new chat with these words in its box. */
  | { readonly kind: 'ask'; readonly label: string; readonly prompt: string }
  | { readonly kind: 'switch'; readonly label: string; readonly on: boolean; readonly method: 'PUT' | 'PATCH'; readonly url: string; readonly bodyOn: unknown; readonly bodyOff: unknown; readonly confirm?: string; /** It cannot be flipped here. */ readonly fixed?: true }
  /** Opens under the part: what is new beside what was there. */
  | { readonly kind: 'details'; readonly label: string; readonly rows: readonly { readonly label: string; readonly now: string; readonly was?: string }[] }
  /** A few answers side by side: each a link, or one call. */
  | { readonly kind: 'pick'; readonly label: string; readonly options: readonly { readonly label: string; readonly on: boolean; readonly href?: string; readonly call?: Omit<Call, 'label'> }[] }
  | { readonly kind: 'pill'; readonly text: string; readonly tone: Tone }
  /** A value in a box; pressing it changes it, where it has a form. */
  | { readonly kind: 'value'; readonly text: string; readonly label: string; readonly form?: Form }
  | { readonly kind: 'chips'; readonly chips: readonly { readonly text: string; readonly take?: Omit<Call, 'label'> }[]; readonly add?: { readonly label: string; readonly form: Form } }
  | { readonly kind: 'words'; readonly text: string; readonly strong?: true };

export interface Cell {
  readonly text: string;
  readonly small?: string;
  readonly strong?: true;
  readonly tone?: Tone;
  readonly href?: string;
  readonly acts?: readonly Act[];
}

export type Part =
  | { readonly kind: 'row'; readonly title: string; readonly says?: string; readonly href?: string; readonly acts?: readonly Act[] }
  | { readonly kind: 'bar'; readonly label: string; /** Its length, 0 to 100. */ readonly pct: number; readonly says: string; readonly tone?: 'bad' | 'warn' }
  | { readonly kind: 'days'; readonly says: string; readonly days: readonly { readonly label: string; readonly value: number; readonly says: string; readonly bad?: true }[]; readonly mark?: { readonly at: number; readonly says: string } }
  /** Bars on end, each a stack of the same names in one order. */
  | { readonly kind: 'stack'; readonly says: string; readonly names: readonly string[]; readonly bars: readonly { readonly label: string; readonly values: readonly number[] }[] }
  | { readonly kind: 'strip'; readonly label: string; readonly days: readonly { readonly tone: 'ok' | 'warn' | 'bad' | 'none'; readonly says: string }[]; readonly says: string }
  | { readonly kind: 'strip-legend' }
  | { readonly kind: 'table'; readonly head: readonly { readonly text: string; readonly n?: true }[]; readonly rows: readonly (readonly Cell[])[] }
  | { readonly kind: 'meter'; readonly parts: readonly { readonly pct: number; readonly name: string; readonly fill: Fill }[]; readonly legend?: true; readonly says?: string }
  | { readonly kind: 'wave'; readonly state: 'on' | 'soon' | 'none'; readonly title: string; readonly says: string; readonly acts?: readonly Act[] }
  | { readonly kind: 'words'; readonly text: string; readonly quiet?: true }
  | RoomPart;

/** What a part of a meter stands for: Sprout itself, what is yours, a team's, a person's. */
export type Fill = 'sprout' | 'yours' | 'team' | 'person' | 'warn';

export interface Stat {
  readonly label: string;
  readonly value: string;
  readonly says: string;
  readonly tone?: 'ok' | 'bad';
}

export interface Card {
  readonly title: string;
  readonly says: string;
  readonly when?: string;
  readonly href: string;
  readonly pill?: { readonly text: string; readonly tone: Tone };
}

export interface Section {
  readonly kind: 'section';
  readonly id: string;
  readonly title: string;
  readonly says?: string;
  readonly acts?: readonly Act[];
  readonly parts: readonly Part[];
}

export type Block =
  | Section
  | { readonly kind: 'stats'; readonly stats: readonly Stat[] }
  | { readonly kind: 'pair'; readonly parts: readonly [Section, Section] }
  | { readonly kind: 'cards'; readonly cards: readonly Card[] }
  | { readonly kind: 'person'; readonly name: string; readonly says: string; readonly pill?: { readonly text: string; readonly tone: Tone } }
  | { readonly kind: 'find'; readonly label: string; readonly value: string; readonly from: readonly Who[]; /** Where a person's page is, before their id. */ readonly href: string }
  | { readonly kind: 'orgcard'; readonly card: OrgCard; readonly answers: Answers; readonly version: number; /** There is a pilot to try it on first. */ readonly pilot: boolean; readonly url: string; readonly back: string }
  /** The way back to the page this one came from, at its foot. */
  | { readonly kind: 'back'; readonly label: string; readonly href: string }
  | { readonly kind: 'note'; readonly text: string; readonly tone?: 'warn' | 'bad'; /** The agent the note is about, whose mark it wears. */ readonly by?: string };

export interface ConsolePage {
  readonly title: string;
  /** What the page is for, in a line. */
  readonly says: string;
  /** What it counted, in place of what it is for: a line to read each time, never folded behind an i. */
  readonly facts?: string;
  /** The section's own first page, which wears the leaf. */
  readonly leaf?: true;
  /** It shows this minute: an open one is read again after this many seconds. */
  readonly again?: number;
  /** The stream that says it moved, held open while someone looks. */
  readonly live?: string;
  readonly acts: readonly Act[];
  readonly blocks: readonly Block[];
  readonly roster?: Roster;
}

export const row = (title: string, says?: string, ...acts: readonly Act[]): Part => ({ kind: 'row', title, ...(says ? { says } : {}), ...(acts.length ? { acts } : {}) });
export const bar = (label: string, value: number, max: number, says: string, tone?: 'bad' | 'warn'): Part => ({ kind: 'bar', label, pct: max > 0 ? Math.max(1, Math.min(100, (value / max) * 100)) : 0, says, ...(tone ? { tone } : {}) });
export const section = (id: string, title: string, parts: readonly Part[], o: { readonly says?: string; readonly acts?: readonly Act[] } = {}): Section => ({ kind: 'section', id, title, ...o, parts });
export const pill = (text: string, tone: Tone): Act => ({ kind: 'pill', text, tone });
export const link = (label: string, href: string, main?: true): Act => ({ kind: 'link', label, href, ...(main ? { main } : {}) });
/** A block or a part that is there only when it has something to say. */
export const when = <T>(is: unknown, ...what: readonly T[]): readonly T[] => (is ? what : []);
