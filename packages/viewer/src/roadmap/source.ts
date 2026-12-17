/**
 * Where a roadmap surface reads its items and puts one in order. On a
 * document the viewer's hub client answers; on the Work tab the page's own
 * session does. Both call the same hub routes (VAN-3036).
 */
import type { RoadmapData, ScheduleData } from '@vantage/layout/core';

/** An item's place among its kind in its lane, as the put verb takes it. */
export type Place = 'first' | 'last' | { readonly before: string } | { readonly after: string };

export interface RoadmapSource {
  /** Reads the items; a map reads one place opened when `place` names it. */
  read(place?: string): Promise<RoadmapData>;
  /** Puts an item in its place, in another horizon when `horizon` is given, and in a scope's lineup when `lineup` names one (VAN-3086); answers why when the hub refuses. */
  place(key: string, horizon: string | undefined, place: Place, lineup?: string): Promise<string | undefined>;
  /** Sets an item's plan, its start and end days (VAN-3053); answers why when the hub refuses. */
  date(key: string, start: string, end: string): Promise<string | undefined>;
  /** One item as the roadmap knows it, for the sheet a schedule card opens. */
  one(key: string): Promise<RoadmapData>;
  /** The keys of the items a query names (VAN-3042), for a find written as a query; throws with the hub's words when it cannot read the query. */
  find(query: string): Promise<ReadonlySet<string>>;
  /** The schedule of its builders (VAN-3166); absent where the mount has no program to draw. */
  schedule?(): Promise<ScheduleData>;
  /** The steering writes a drag on the schedule makes; each answers why when the hub refuses. */
  steer?: Steering;
}

/** The writes that steer running work from the schedule (VAN-5055): an item from one order to another, a line handed out, a builder nudged. */
export interface Steering {
  /** Moves an item off one order and onto another; with no `from`, onto the order alone. */
  moveGoal(key: string, from: string | undefined, to: string): Promise<string | undefined>;
  /** Hands work out: a new order in `kind` that waits on each item in turn, the first taken off the order `from` when it was another's item (VAN-5063). */
  handOut(kind: string, title: string, goals: readonly string[], from?: string): Promise<string | undefined>;
  /** Tells a builder a line, as its person would. */
  nudge(run: string, text: string): Promise<string | undefined>;
}

/** Reads a schedule from the hub with the page's session. */
async function readSchedule(api: string, q: Readonly<Record<string, string>>): Promise<ScheduleData> {
  const res = await fetch(`${api}/schedule?${new URLSearchParams(q).toString()}`, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(j.message ?? `The schedule could not be read (${res.status}).`);
  }
  return (await res.json()) as ScheduleData;
}

/** One item as a roadmap of one, across kinds (VAN-3068). */
async function readOne(api: string, key: string): Promise<RoadmapData> {
  const res = await fetch(`${api}/roadmap?${new URLSearchParams({ query: `key: ${key}` }).toString()}`, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
  if (!res.ok) throw new Error(`${key} could not be read (${res.status}).`);
  return (await res.json()) as RoadmapData;
}

/** How many pages of a query a find reads, at the hub's most rows a page. */
const FIND_PAGES = 5;

/** The keys a query names, a page at a time, up to FIND_PAGES pages. */
async function readFind(api: string, query: string): Promise<ReadonlySet<string>> {
  const keys = new Set<string>();
  let next: string | undefined = /(^|\s)limit:/.test(query) ? query : `${query} limit: 100`;
  for (let i = 0; next && i < FIND_PAGES; i++) {
    const res = await fetch(`${api}/items?${new URLSearchParams({ query: next, fields: 'key' }).toString()}`, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
    const j = (await res.json().catch(() => ({}))) as { rows?: { key: string }[]; next?: string; message?: string; error?: string };
    if (!res.ok) throw new Error(j.message ?? j.error ?? `The query could not be read (${res.status}).`);
    for (const r of j.rows ?? []) keys.add(r.key);
    next = j.next;
  }
  return keys;
}

/** The steering writes, through the same verbs every caller uses. */
function steeringOf(api: string, csrf: string | undefined): Steering {
  return {
    async moveGoal(key, from, to) {
      const off = from ? await send(api, csrf, 'POST', `/items/${encodeURIComponent(from)}/links`, { rel: 'waits-on', target: key, remove: true }) : undefined;
      return off ?? send(api, csrf, 'POST', `/items/${encodeURIComponent(to)}/links`, { rel: 'waits-on', target: key });
    },
    async handOut(kind, title, goals, from) {
      const off = from && goals[0] ? await send(api, csrf, 'POST', `/items/${encodeURIComponent(from)}/links`, { rel: 'waits-on', target: goals[0], remove: true }) : undefined;
      if (off) return off;
      // The order and its items, in the order they run, land in one act or not at all.
      return send(api, csrf, 'PUT', '/items', { kind, title, waits: goals });
    },
    nudge: (run, text) => send(api, csrf, 'POST', `/runs/${encodeURIComponent(run)}/steer`, { text }),
  };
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

/** What an Orchestrate mount reads (VAN-3126): a space's plan in one mode. */
export interface MapOf {
  readonly space: string;
  readonly mode: string;
}

/** A source over a space's plan: every place, or one place opened. It is read, never put in order here. */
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
    one: (key) => readOne(api, key),
    find: (query) => readFind(api, query),
    date: dateOf(api, csrf),
    schedule: () => readSchedule(api, { space: map.space, mode: map.mode }),
    steer: steeringOf(api, csrf),
  };
}

/** A source over the hub's routes from a page with a session: the roadmap read, narrowed by the query, and the put verb. */
export function hubSource(api: string, prefix: string, query: Readonly<Record<string, string>>, csrf: string | undefined, space?: string): RoadmapSource {
  const where = prefix ? { kind: prefix } : space ? { space, mode: 'everything' } : undefined;
  return {
    ...(where ? { schedule: () => readSchedule(api, where), steer: steeringOf(api, csrf) } : {}),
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
    one: (key) => readOne(api, key),
    find: (query) => readFind(api, query),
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
