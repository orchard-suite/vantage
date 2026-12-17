/**
 * Keeps a roadmap live (VAN-3036, VAN-3166): it reads again a moment after
 * the kind's initiative says its items moved or the reader's own initiative says
 * something of theirs did, and every minute while the page is in view, so
 * a builder's quiet time and the freshness stay true. Each initiative only
 * says that something moved; the page reads again as its reader.
 */
import { PERSON_EVENTS_PATH } from '../../../hub/src/web/app-paths.ts';

/** How long it waits after a word for the rest of a burst. */
const SETTLE_MS = 400;
/** How often it reads again while in view with no word. */
const EVERY_MS = 60_000;

export interface Reloads {
  load(): Promise<void>;
}

/** Starts the initiatives and the minute; the answer stops them. */
export function keepLive(surface: Reloads, opts: { readonly events?: string; readonly person: boolean }): () => void {
  let settle: ReturnType<typeof setTimeout> | undefined;
  const soon = (): void => {
    clearTimeout(settle);
    settle = setTimeout(() => void surface.load(), SETTLE_MS);
  };
  const streams = [opts.events, opts.person ? PERSON_EVENTS_PATH : undefined].filter((u): u is string => u !== undefined && typeof EventSource === 'function').map((u) => new EventSource(u));
  for (const es of streams) es.addEventListener('items', soon);
  const minute = setInterval(() => {
    if (document.visibilityState === 'visible') void surface.load();
  }, EVERY_MS);
  const back = (): void => {
    if (document.visibilityState === 'visible') soon();
  };
  document.addEventListener('visibilitychange', back);
  return () => {
    clearTimeout(settle);
    clearInterval(minute);
    document.removeEventListener('visibilitychange', back);
    for (const es of streams) es.close();
  };
}
