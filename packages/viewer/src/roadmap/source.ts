/**
 * Where a roadmap surface reads its items and puts one in order. On a
 * document the viewer's hub client answers; on the Work tab the page's own
 * session does. Both call the same hub routes (VAN-3036).
 */
import type { RoadmapData } from '@vantage/layout/core';

/** An item's place among its kind in its lane, as the put verb takes it. */
export type Place = 'first' | 'last' | { readonly before: string } | { readonly after: string };

export interface RoadmapSource {
  /** Reads the items; a map reads one place opened when `place` names it. */
  read(place?: string): Promise<RoadmapData>;
  /** Puts an item in its place, in another horizon when `horizon` is given, and in a scope's lineup when `lineup` names one (VAN-3086); answers why when the hub refuses. */
  place(key: string, horizon: string | undefined, place: Place, lineup?: string): Promise<string | undefined>;
  /** Sets an item's plan, its start and end days (VAN-3053); answers why when the hub refuses. */
  date(key: string, start: string, end: string): Promise<string | undefined>;
}

/** Sends one write to the hub with the page's session; answers why when it is refused. */
async function send(api: string, csrf: string | undefined, method: string, path: string, body: unknown): Promise<string | undefined> {
  const res = await fetch(`${api}${path}`, { method, credentials: 'same-origin', headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID(), ...(csrf ? { 'x-csrf-token': csrf } : {}) }, body: JSON.stringify(body) });
  if (res.ok) return undefined;
  const j = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  return j.message ?? j.error ?? 'That did not land; try again.';
}

/** A plan is two labels on the item, start and end; it is never proof and never a status (VAN-3009). */
const dateOf = (api: string, csrf: string | undefined) => (key: string, start: string, end: string) => send(api, csrf, 'PUT', '/items', { item: key, labels: { start, end } });

/** What a map mount reads (VAN-3126): a space's map in one mode. */
export interface MapOf {
  readonly space: string;
  readonly mode: string;
}

/** A source over a space's map: every place, or one place opened. A map is read, never put in order here. */
export function mapSource(api: string, map: MapOf, csrf: string | undefined): RoadmapSource {
  return {
    async read(place) {
      const q = new URLSearchParams({ mode: map.mode, ...(place ? { open: place } : {}) });
      const res = await fetch(`${api}/workspaces/${encodeURIComponent(map.space)}/map?${q.toString()}`, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(j.message ?? `The map could not be read (${res.status}).`);
      }
      return (await res.json()) as RoadmapData;
    },
    place: async () => 'A map is read here; order the work on its own roadmap.',
    date: dateOf(api, csrf),
  };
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
    date: dateOf(api, csrf),
    async place(key, horizon, place, lineup) {
      const put = (method: string, path: string, body: unknown): Promise<string | undefined> => send(api, csrf, method, path, body);
      const labels = horizon === undefined ? {} : { labels: { horizon: horizon || null } };
      if (!lineup) return put('PUT', '/items', { item: key, place, ...labels });
      // A lineup's order is the scope's, not the kind's: a move to another horizon is its own put, then the place in the lineup.
      const moved = horizon === undefined ? undefined : await put('PUT', '/items', { item: key, ...labels });
      return moved ?? put('POST', `/steering/${encodeURIComponent(lineup)}/lineup`, { item: key, place });
    },
  };
}
