/**
 * The asks the reader acted on, which leave every page at once though a read
 * straight after may still hold them: the queue is kept by a worker
 * (VAN-3123), and another system can list an approval until it has judged
 * the act. They live in the query cache, so the Inbox and Today share them
 * and a page drawn again at a new address still leaves them out. An ask is
 * left out as it stood when the reader acted: once the page that draws it
 * no longer lists it, or lists it asking something else (the item's second
 * question, the next round of the same approval), it drops out of the set
 * and shows again.
 */
import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';

const GONE_KEY = ['asks', 'gone'] as const;

export interface Gone {
  readonly has: (id: string) => boolean;
  readonly ids: ReadonlySet<string>;
  /** Leaves it out from now, as the reader acts on it. */
  readonly hide: (id: string) => void;
  /** Shows it again, when the act did not go through. */
  readonly show: (id: string) => void;
}

/** What an ask asks: a row of the same thing that asks something else has another. */
export const printOf = (r: DeskRow): string => JSON.stringify([r.form, r.lane, r.what, r.at, r.head ?? null, r.asks ?? null]);

/** The asks the reader acted on; `listed` is every ask the page draws, and one it no longer lists as it stood leaves the set. */
export function useGone(listed: readonly DeskRow[]): Gone {
  const client = useQueryClient();
  const kept = useQuery({ queryKey: GONE_KEY, queryFn: () => new Map<string, string>(), initialData: () => new Map<string, string>(), staleTime: Infinity, gcTime: Infinity }).data;
  const change = (f: (s: Map<string, string>) => void): void =>
    void client.setQueryData<ReadonlyMap<string, string>>(GONE_KEY, (was) => {
      const next = new Map(was);
      f(next);
      return next;
    });
  const prints = new Map(listed.map((r) => [r.id, printOf(r)]));
  const key = JSON.stringify([...prints]);
  const stands = ([id, print]: readonly [string, string]): boolean => prints.get(id) === print;
  useEffect(() => {
    if (![...kept].every(stands))
      change((s) => {
        for (const x of [...s]) if (!stands(x)) s.delete(x[0]);
      });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const ids = useMemo(() => new Set([...kept].filter(stands).map(([id]) => id)), [kept, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ids, has: (id) => ids.has(id), hide: (id) => change((s) => s.set(id, prints.get(id) ?? '')), show: (id) => change((s) => s.delete(id)) };
}
