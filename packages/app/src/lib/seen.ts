/**
 * Where in the item feed each page drawn was read (VANW-7758). The hub says
 * it with the page's model, and every write says it back, so a press on a
 * page that is behind is refused only when what it rests on changed since,
 * and no button is shut for being on one. A control under a page, a peek,
 * or a card sends that one's own place; a write from anywhere else sends
 * the oldest place on screen, which can only ask for more care.
 */
import { createContext, use, useEffect } from 'react';
import { SEEN_HEADER } from '../../../hub/src/web/app-paths.ts';

/** The place the thing around a control was read at; none where nothing says. */
export const SeenContext = createContext<number | undefined>(undefined);

const onScreen = new Map<symbol, number>();

/** Counts a page as on screen, at the place it was read, while it is drawn. */
export function useShown(seen: number | undefined): void {
  useEffect(() => {
    if (seen === undefined) return;
    const id = Symbol('page');
    onScreen.set(id, seen);
    return () => void onScreen.delete(id);
  }, [seen]);
}

/** The place an answer says its page was read at. */
export function seenIn(headers: Headers): number | undefined {
  const n = Number(headers.get(SEEN_HEADER) || NaN);
  return Number.isSafeInteger(n) ? n : undefined;
}

/** The header a write from under this place sends; empty where none is known, so the write sends the oldest on screen. */
export const seenAt = (seen: number | undefined): Readonly<Record<string, string>> => (seen === undefined ? {} : { [SEEN_HEADER]: String(seen) });

/** The oldest place on screen, as every write sends it unless its control knows its own. */
export const seenOnScreen = (): Readonly<Record<string, string>> => seenAt(onScreen.size ? Math.min(...onScreen.values()) : undefined);

/** The header for a write from this control's own page or card. */
export const useSeen = (): Readonly<Record<string, string>> => seenAt(use(SeenContext));

/** The refusals that say the thing moved on, by their words: a refusal travels to its line as words. */
const moved = new Set<string>();
export const noteMovedOn = (words: string): void => void moved.add(words);
/** Whether these words are a refusal because the thing moved on since its page was read. */
export const isMovedOn = (words: string | null | undefined): boolean => !!words && moved.has(words);

/** Where a card draws its refusals that the thing moved on: at its foot, one line for the whole card. None where each control draws its own. */
export const MovedFoot = createContext<((words: string | null) => void) | undefined>(undefined);
