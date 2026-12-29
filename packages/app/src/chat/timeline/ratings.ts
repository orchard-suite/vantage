/**
 * What the person said of a conversation's answers, read once for each
 * conversation shown and kept while the page is open. A press shows at once
 * and goes back when the hub refuses it.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { ratingsPath } from '../../../../hub/src/sprout/paths.ts';
import type { Rated, Ratings } from '../../../../hub/src/sprout/watch/ratings-shape.ts';
import { get, send } from '../../lib/api.ts';

const held = new Map<string, Ratings>();
const reading = new Set<string>();
const listeners = new Set<() => void>();
const NONE: Ratings = {};

function keep(conversation: string, next: Ratings): void {
  held.set(conversation, next);
  for (const l of listeners) l();
}
const listen = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

function read(conversation: string): void {
  if (held.has(conversation) || reading.has(conversation)) return;
  reading.add(conversation);
  get<Ratings>(ratingsPath(conversation))
    .then((r) => keep(conversation, r ?? NONE), () => undefined)
    .finally(() => reading.delete(conversation));
}

/** The person's word on one answer, if they gave one. */
export function useRated(conversation: string, turn: string): Rated | undefined {
  useEffect(() => read(conversation), [conversation]);
  return useSyncExternalStore(listen, () => held.get(conversation)?.[turn]);
}

/** Says how an answer was; none takes the word away. It throws what the hub said when it was not kept. */
export async function rate(conversation: string, turn: string, said: Rated | null): Promise<void> {
  const was = held.get(conversation) ?? NONE;
  const { [turn]: _before, ...rest } = was;
  keep(conversation, said ? { ...rest, [turn]: said } : rest);
  try {
    await send('POST', ratingsPath(conversation), { turn, up: said ? said.up : null, ...(said?.why ? { why: said.why } : {}), ...(said?.note ? { note: said.note } : {}) });
  } catch (e) {
    keep(conversation, was);
    throw e;
  }
}
