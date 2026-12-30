/**
 * A space's setup, read for what it names (VAN-3179 points 6 and 8): the
 * stages of its kinds, the rules they hold, its boards' shared views, its lists' defaults, and
 * the saved queries about its work. Each reader knows one kind of setup:
 * what a kind's new definition would break in it, and what of it nobody
 * used in a window. A save of a kind asks every reader before it saves,
 * and a space's unused setup is what every reader answers. A new kind of
 * setup that names a stage or a field is one reader here, never a special
 * case in the save or the space page (`registry.ts` lists them).
 */
import type { Db } from '../db/db.ts';
import type { KindDef, KindRow } from '../tracking/kinds.ts';

/** One piece of setup, as a person finds it: what it is, its name, where it opens, and the kind it is about. */
export interface SetupThing {
  readonly what: string;
  readonly name: string;
  readonly href: string;
  /** The kind it belongs to or reads, by address; absent when it reads a whole space. */
  readonly kind?: string;
}

/** Setup a save would break, with what it names that the save takes away or leaves out. */
export interface Broken extends SetupThing {
  readonly why: string;
}

/** Setup nobody used in the window, with the day it was last used, when the hub knows one. */
export interface Unused extends SetupThing {
  readonly last?: string;
  /** What taking it away does, for the clean-up a lead accepts. */
  readonly remove: Removal;
}

/** How a clean-up takes one piece away: a stage leaves its kind's flow, a rule leaves its kind's file, a view or a query is deleted. */
export type Removal = { readonly stage: string; readonly kind: string } | { readonly boardView: string; readonly place: string } | { readonly savedQuery: string } | { readonly listDefault: string } | { readonly dashboard: string } | { readonly rule: string; readonly kind: string };

/** The space a reader looks in. */
export interface SetupSpace {
  readonly id: string;
  readonly slug: string;
  readonly settings: Readonly<Record<string, unknown>>;
}

/** A kind's save, as a reader sees it: the kind, its space, and its definition before and after. */
export interface KindSave {
  readonly kind: Pick<KindRow, 'id' | 'org_id' | 'address' | 'workspace_id'>;
  readonly space: SetupSpace;
  readonly before: KindDef;
  readonly after: KindDef;
}

export interface SetupReader {
  /** What it reads, as a person says it: `board view`, `saved query`. */
  readonly what: string;
  /** What of its setup the new definition breaks that the old one did not. */
  breaks?(db: Db, save: KindSave): Promise<Broken[]>;
  /** What of its setup in a space nobody used since the day given. */
  unused?(db: Db, orgId: string, space: SetupSpace, since: Date): Promise<Unused[]>;
}

/** The states and labels a definition has that another lacks. */
export function takenFrom(before: Pick<KindDef, 'states' | 'labels'>, after: Pick<KindDef, 'states' | 'labels'>): { readonly states: readonly string[]; readonly labels: readonly string[] } {
  const states = new Set(after.states.map((s) => s.id));
  const labels = new Set(after.labels.map((l) => l.name));
  return { states: before.states.map((s) => s.id).filter((s) => !states.has(s)), labels: before.labels.map((l) => l.name).filter((l) => !labels.has(l)) };
}

/** The field a list's column or grouping id names, `l-<field>`, or undefined for one of the hub's own. */
export const fieldOf = (id: string | undefined): string | undefined => (id?.startsWith('l-') ? id.slice(2) : undefined);
