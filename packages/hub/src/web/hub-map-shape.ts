/**
 * The Control room's shape (VAN-5048): its boxes, columns, and the model the
 * page and the text address read. It imports only shapes that import
 * nothing, so the app's bundle reads it without the hub's server code.
 */
import type { Undo } from './changes-shape.ts';
import type { AdminPage } from './settings-model.ts';
import type { SystemRole } from '../auth/principal.ts';

export const BOX_IDS = ['connectors', 'agents', 'people', 'tokens', 'workers', 'door', 'index', 'database', 'files', 'jobs', 'notices', 'publications', 'organization', 'workspaces', 'records', 'budgets'] as const;
export type BoxId = (typeof BOX_IDS)[number];

export const COLUMNS = ['in', 'hub', 'out', 'band'] as const;
export type Column = (typeof COLUMNS)[number];

/** Each column's name, as the map and the text address say it. */
export const COLUMN_WORD: Readonly<Record<Column, string>> = { in: 'What comes in', hub: 'What the hub does', out: 'What goes out', band: 'Who runs it' };

/** A box's health: answering, worth a look, broken, or not set up. */
export type Tone = 'ok' | 'warn' | 'bad' | 'idle';

/** A page an admin opens from a box's drawer. */
export interface Room {
  readonly label: string;
  readonly href: string;
  /** The room of the roles table it is in (VAN-2034): who acts there acts on it. */
  readonly page: AdminPage;
  /** A role it needs past the room's own, when the act reaches content: only a Platform admin takes it. */
  readonly role?: SystemRole;
}

/** What a box says is wrong, as the headline and Needs an admin say it: the number as a link, and the rest of the sentence. */
export interface Issue {
  readonly link: string;
  readonly rest: string;
  /** What Needs an admin says under it, and the act that fixes it. */
  readonly detail: string;
  readonly act: Room;
  /** What the act leads to, said before it runs. */
  readonly result: string;
  /** A wait the Inbox already holds one ask each for (an approval), so the Admin lane leaves it out. */
  readonly gated?: true;
}

export interface MapBox {
  readonly id: BoxId;
  readonly col: Column;
  readonly title: string;
  /** The one number. */
  readonly n: string;
  readonly small: string;
  readonly tone: Tone;
  readonly status: string;
  readonly issue?: Issue;
  /** The drawer: a sentence, the lines under it, and the rooms it opens. */
  readonly lead: string;
  readonly lines: readonly { readonly text: string; readonly note?: string; readonly tone?: Tone }[];
  readonly rooms: readonly Room[];
}

/** A wire from a box to the next column's box, as thick as the traffic it carries (1.5 to 9). */
export interface Wire {
  readonly from: BoxId;
  readonly to: BoxId;
  readonly weight: number;
  readonly says: string;
}

export interface Need {
  /** What it is about, steady while its cause lasts: a box's id, or a governance finding's kind and subject. */
  readonly id: string;
  readonly tone: 'bad' | 'warn';
  readonly title: string;
  readonly detail: string;
  /** The room that fixes it. */
  readonly act?: Room;
  /** What the act leads to, said before it runs. */
  readonly result: string;
  readonly gated?: true;
}

export interface Change {
  readonly at: string;
  readonly when: string;
  readonly who: string;
  readonly what: string;
  readonly target?: string;
  /** The act that puts it back, for an act whose inverse holds. */
  readonly undo?: Undo;
}

/** A headline's part: plain words, or a number that links to its box. */
export type Said = { readonly text: string } | { readonly text: string; readonly box: BoxId; readonly tone: 'bad' | 'warn' };

/** Sprout's own place above the map: the section it opens, four numbers, and its worst trouble. */
export interface SproutBand {
  readonly href: string;
  readonly on: boolean;
  readonly stats: readonly { readonly label: string; readonly value: string }[];
  /** How many apps have a problem open. */
  readonly troubled: number;
  /** The worst problem, in words. */
  readonly trouble?: string;
}

export interface HubMapModel {
  readonly at: string;
  readonly headline: readonly Said[];
  readonly sprout: SproutBand;
  readonly boxes: readonly MapBox[];
  readonly wires: readonly Wire[];
  readonly needs: readonly Need[];
  readonly changes: readonly Change[];
  /** The week's acts by machines, kept apart from people's. */
  readonly apart: string;
  /** The rooms the map's head opens: those no box holds. */
  readonly head: readonly Room[];
}
