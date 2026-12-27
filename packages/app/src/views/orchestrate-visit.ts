/**
 * What a person picked on Orchestrate on this visit. Work and Map read the
 * one visit, so a pick made on one is a pick on the other (VAN-3180). It
 * lasts as long as the tab, and a reload keeps it; the hub never holds it.
 */
import { useSyncExternalStore } from 'react';

const KEY = 'orchestrate.picks';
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

export const usePicks = (): ReadonlySet<string> => useSyncExternalStore(subscribe, current, current);
