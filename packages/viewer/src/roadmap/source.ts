/**
 * Where a roadmap surface reads its items and puts one in order. On a
 * document the viewer's hub client answers; on the Work tab the page's own
 * session does. Both call the same hub routes (VAN-3036).
 */
import type { RoadmapData } from '@vantage/layout/core';

/** An item's place among its kind in its lane, as the put verb takes it. */
export type Place = 'first' | 'last' | { readonly before: string } | { readonly after: string };

export interface RoadmapSource {
  read(): Promise<RoadmapData>;
  /** Puts an item in its place, in another horizon when `horizon` is given, and in a scope's lineup when `lineup` names one (VAN-3086); answers why when the hub refuses. */
  place(key: string, horizon: string | undefined, place: Place, lineup?: string): Promise<string | undefined>;
}

/** A source over the hub's routes from a page with a session: the roadmap read, narrowed by the query, and the put verb. */
export function hubSource(api: string, prefix: string, query: Readonly<Record<string, string>>, csrf: string | undefined): RoadmapSource {
  return {
    async read() {
      const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== ''));
      // A roadmap of one kind, or with no kind the items its query names across kinds (VAN-3068).
      const at = prefix ? `${api}/kinds/${encodeURIComponent(prefix)}/roadmap` : `${api}/roadmap`;
      const res = await fetch(`${at}${q.size ? `?${q.toString()}` : ''}`, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(res.status === 404 ? `There is no kind ${prefix} you may read.` : (j.message ?? `The items could not be read (${res.status}).`));
      }
      return (await res.json()) as RoadmapData;
    },
    async place(key, horizon, place, lineup) {
      const send = async (method: string, path: string, body: unknown): Promise<string | undefined> => {
        const res = await fetch(`${api}${path}`, { method, credentials: 'same-origin', headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID(), ...(csrf ? { 'x-csrf-token': csrf } : {}) }, body: JSON.stringify(body) });
        if (res.ok) return undefined;
        const j = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
        return j.message ?? j.error ?? 'That did not land; try again.';
      };
      const labels = horizon === undefined ? {} : { labels: { horizon: horizon || null } };
      if (!lineup) return send('PUT', '/items', { item: key, place, ...labels });
      // A lineup's order is the scope's, not the kind's: a move to another horizon is its own put, then the place in the lineup.
      const moved = horizon === undefined ? undefined : await send('PUT', '/items', { item: key, ...labels });
      return moved ?? send('POST', `/steering/${encodeURIComponent(lineup)}/lineup`, { item: key, place });
    },
  };
}
