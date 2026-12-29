/**
 * What a person picked on this visit, and whether they folded where to
 * start. Orchestrate's Work and Map read the one visit, so a pick made on
 * one is a pick on the other (VAN-3180); a space's Work starts with nothing
 * picked elsewhere. Picks last as long as the tab, and a reload keeps them;
 * the hub never holds them.
 */
import { useSyncExternalStore } from 'react';

const KEY = 'orchestrate.picks';
const PLACE = 'orchestrate.picks.at';
const NONE: ReadonlySet<string> = new Set();

function read(): ReadonlySet<string> {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as string[] | null;
    return Array.isArray(v) ? new Set(v) : NONE;
  } catch {
    return NONE;
  }
}

let now: ReadonlySet<string> | undefined;
const listeners = new Set<() => void>();
const current = (): ReadonlySet<string> => (now ??= read());

function set(next: ReadonlySet<string>): void {
  now = next;
  try {
    sessionStorage.setItem(KEY, JSON.stringify([...next]));
  } catch {
    // A browser that keeps nothing still has the picks until a reload.
  }
  for (const l of listeners) l();
}

export const picks = {
  /** Lets go of what was picked on another page of work. */
  on(place: string): void {
    try {
      const was = sessionStorage.getItem(PLACE);
      sessionStorage.setItem(PLACE, place);
      if (was !== null && was !== place) picks.clear();
    } catch {
      picks.clear();
    }
  },
  /** Picks these keys, or lets them go when every one is picked. */
  toggle(keys: readonly string[]): void {
    const v = current();
    set(keys.every((k) => v.has(k)) ? new Set([...v].filter((k) => !keys.includes(k))) : new Set([...v, ...keys]));
  },
  only(keys: readonly string[]): void {
    set(new Set(keys));
  },
  clear(): void {
    if (current().size) set(NONE);
  },
};

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** The saved view whose form is open on Work, by its slug: Change the view opens it from Plans. */
let changing: string | undefined;
const waiting = new Set<() => void>();
export const viewChange = {
  open(slug: string | undefined): void {
    changing = slug;
    for (const l of waiting) l();
  },
};
export const useViewChange = (): string | undefined =>
  useSyncExternalStore(
    (l) => {
      waiting.add(l);
      return () => void waiting.delete(l);
    },
    () => changing,
    () => changing,
  );

export const usePicks = (): ReadonlySet<string> => useSyncExternalStore(subscribe, current, current);

const FOLD = 'orchestrate.start.folded';
let folded: boolean | undefined;
const folds = new Set<() => void>();
const readFold = (): boolean => {
  try {
    return localStorage.getItem(FOLD) === '1';
  } catch {
    return false;
  }
};
/** Whether the reader folded the strip that says where to start: it stays folded on this browser until they open it. */
export const startFold = {
  set(next: boolean): void {
    folded = next;
    try {
      if (next) localStorage.setItem(FOLD, '1');
      else localStorage.removeItem(FOLD);
    } catch {
      // A browser that keeps nothing folds it for this visit.
    }
    for (const l of folds) l();
  },
};
export const useStartFold = (): boolean =>
  useSyncExternalStore(
    (l) => {
      folds.add(l);
      return () => void folds.delete(l);
    },
    () => (folded ??= readFold()),
    () => false,
  );
