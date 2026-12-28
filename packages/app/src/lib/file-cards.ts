/**
 * What the hub knows of the files a chat's cards show (VAN-5028), asked
 * for in one request however many cards a chat holds, and asked again when
 * the hub says something of the person's files moved. It never waits for
 * the store that keeps them.
 */
import { useSyncExternalStore } from 'react';
import type { FileCard } from '../../../hub/src/files/home.ts';
import { get } from './api.ts';
import { hearPerson } from './person-stream.ts';

/** The most files one request names, which the hub's API holds it to. */
const EACH = 100;

const cards = new Map<string, FileCard | null>();
/** The cards on the page now, by the file's id, and who hears of each. */
const shown = new Map<string, Set<() => void>>();
const asked = new Set<string>();
let stopHearing: (() => void) | undefined;

function ask(id: string): void {
  asked.add(id);
  if (asked.size === 1) queueMicrotask(read);
}

function read(): void {
  const all = [...asked];
  asked.clear();
  for (let i = 0; i < all.length; i += EACH) {
    const ids = all.slice(i, i + EACH);
    get<{ cards?: readonly FileCard[] }>(`/api/v1/files/cards?${ids.map((id) => `file=${encodeURIComponent(id)}`).join('&')}`)
      .then((r) => r.cards ?? [])
      .catch((): readonly FileCard[] => [])
      .then((got) => {
        const by = new Map(got.map((c) => [c.address, c]));
        for (const id of ids) {
          // A read that failed keeps what the card showed.
          const c = by.get(`files/${id}`);
          if (c || !cards.has(id)) cards.set(id, c ?? null);
          shown.get(id)?.forEach((heard) => heard());
        }
      });
  }
}

function watch(id: string | null): (heard: () => void) => () => void {
  return (heard) => {
    if (id === null) return () => undefined;
    const set = shown.get(id) ?? new Set();
    shown.set(id, set.add(heard));
    stopHearing ??= hearPerson('files', () => [...shown.keys()].forEach(ask));
    ask(id);
    return () => {
      set.delete(heard);
      if (set.size) return;
      shown.delete(id);
      cards.delete(id);
      if (shown.size) return;
      stopHearing?.();
      stopHearing = undefined;
    };
  };
}

/** What the hub knows of a file, by its id: undefined until it answers, null when it knows nothing. */
export function useFileCard(id: string | null): FileCard | null | undefined {
  return useSyncExternalStore(watches(id), () => (id === null ? null : cards.get(id)));
}

/** One watch for each id, so a card that draws again keeps its own. */
const kept = new Map<string | null, ReturnType<typeof watch>>();
const watches = (id: string | null): ReturnType<typeof watch> => {
  let w = kept.get(id);
  if (!w) kept.set(id, (w = watch(id)));
  return w;
};
