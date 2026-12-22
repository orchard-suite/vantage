/**
 * The asks the reader acted on, which leave every page at once though a read
 * straight after may still hold them: the queue is kept by a worker
 * (VAN-3123), and another system can list an approval until it has judged
 * the act. They live in the query cache, so the Inbox and Today share them
 * and a page drawn again at a new address still leaves them out. An ask
 * drops out of the set once the page that draws it no longer lists it, so
 * one that comes back (the next round of the same approval) shows again.
 */
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

const GONE_KEY = ['asks', 'gone'] as const;

export interface Gone {
  readonly has: (id: string) => boolean;
  readonly ids: ReadonlySet<string>;
  /** Leaves it out from now, as the reader acts on it. */
  readonly hide: (id: string) => void;
  /** Shows it again, when the act did not go through. */
  readonly show: (id: string) => void;
}

/** The asks the reader acted on; `listed` is every ask the page draws, and one it no longer lists leaves the set. */
export function useGone(listed: readonly string[]): Gone {
  const client = useQueryClient();
  const ids = useQuery({ queryKey: GONE_KEY, queryFn: () => new Set<string>(), initialData: () => new Set<string>(), staleTime: Infinity, gcTime: Infinity }).data;
  const change = (f: (s: Set<string>) => void): void =>
    void client.setQueryData<ReadonlySet<string>>(GONE_KEY, (was) => {
      const next = new Set(was);
      f(next);
      return next;
    });
  const key = listed.join('\n');
  useEffect(() => {
    const on = new Set(listed);
    if ([...ids].some((id) => !on.has(id)))
      change((s) => {
        for (const id of [...s]) if (!on.has(id)) s.delete(id);
      });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ids, has: (id) => ids.has(id), hide: (id) => change((s) => s.add(id)), show: (id) => change((s) => s.delete(id)) };
}
