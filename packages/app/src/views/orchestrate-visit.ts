/**
 * What a person did to Orchestrate on this visit: the tiles they hid for
 * now, what they picked, the groups they opened, and how each look groups.
 * The map and the List read the one visit, so a pick made on one is a pick
 * on the other (VAN-3180, VAN-5044 point 4). It lasts as long as the tab,
 * and a reload keeps it; the hub never holds it.
 */
import { useSyncExternalStore } from 'react';
import type { WorkGroup } from '../../../hub/src/prefs/orchestrate.ts';

export interface Visit {
  readonly hidden: ReadonlySet<string>;
  readonly picks: ReadonlySet<string>;
  /** The List shows the picks alone. */
  readonly only: boolean;
  /** The List's groups opened past their first rows, and how far; a reload folds them again. */
  readonly full: Readonly<Record<string, Opened>>;
  readonly group: { readonly map?: WorkGroup; readonly list?: WorkGroup };
  /** Tiles picked whose rows are on the way, each with the places they load with: picked once they come. */
  readonly wants: Readonly<Record<string, readonly string[]>>;
}

/** How far a group is open: a screen of rows, or all of them. */
export type Opened = 'some' | 'all';

const KEY = 'orchestrate.visit';
const NONE: ReadonlySet<string> = new Set();
const FRESH: Visit = { hidden: NONE, picks: NONE, only: false, full: {}, group: {}, wants: {} };

function read(): Visit {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { hidden?: string[]; picks?: string[]; only?: boolean; group?: Visit['group'] } | null;
    return v ? { hidden: new Set(v.hidden), picks: new Set(v.picks), only: v.only === true, full: {}, group: v.group ?? {}, wants: {} } : FRESH;
  } catch {
    return FRESH;
  }
}

let now: Visit | undefined;
const listeners = new Set<() => void>();
const current = (): Visit => (now ??= read());

function set(next: Visit): void {
  // With nothing picked there is no "only the picked" to show.
  now = next.picks.size ? next : { ...next, only: false };
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ hidden: [...now.hidden], picks: [...now.picks], only: now.only, group: now.group }));
  } catch {
    // A browser that keeps nothing still has the visit until a reload.
  }
  for (const l of listeners) l();
}

const without = (s: ReadonlySet<string>, keys: readonly string[]): Set<string> => new Set([...s].filter((k) => !keys.includes(k)));

/** The acts on the visit. */
export const visit = {
  /** Picks these keys, or lets them go when every one is picked. */
  pick(keys: readonly string[]): void {
    const v = current();
    const all = keys.every((k) => v.picks.has(k));
    set({ ...v, picks: all ? without(v.picks, keys) : new Set([...v.picks, ...keys]) });
  },
  clear(): void {
    set({ ...current(), picks: NONE });
  },
  /** Hides tiles or items; what of them was picked is let go, so no act reaches what is out of sight. */
  hide(ids: readonly string[], keys: readonly string[]): void {
    const v = current();
    set({ ...v, hidden: new Set([...v.hidden, ...ids]), picks: without(v.picks, keys) });
  },
  show(id: string): void {
    const v = current();
    set({ ...v, hidden: without(v.hidden, [id]) });
  },
  only(): void {
    const v = current();
    set({ ...v, only: !v.only });
  },
  /** Opens a group of the List: a screen of its rows, then all of them. */
  open(id: string): void {
    const v = current();
    set({ ...v, full: { ...v.full, [id]: v.full[id] ? 'all' : 'some' } });
  },
  /** Opens a fold of the List, or closes it. */
  toggle(id: string): void {
    const { [id]: was, ...rest } = current().full;
    set({ ...current(), full: was ? rest : { ...rest, [id]: 'some' } });
  },
  /** Picks a tile whose rows load with its place, once they come. */
  want(tile: string, lanes: readonly string[]): void {
    const v = current();
    set({ ...v, wants: { ...v.wants, [tile]: lanes } });
  },
  /** Picks the wanted tiles whose rows came, by their keys. */
  took(tiles: Readonly<Record<string, readonly string[]>>): void {
    const v = current();
    const wants = Object.fromEntries(Object.entries(v.wants).filter(([t]) => !tiles[t]));
    set({ ...v, wants, picks: new Set([...v.picks, ...Object.values(tiles).flat()]) });
  },
  group(look: 'map' | 'list', by: WorkGroup): void {
    const v = current();
    set({ ...v, full: {}, group: { ...v.group, [look]: by } });
  },
  /** Back to an untouched visit. */
  forget(): void {
    set(FRESH);
  },
};

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export const useVisit = (): Visit => useSyncExternalStore(subscribe, current, current);
