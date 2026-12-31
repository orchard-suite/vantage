/**
 * Where a roadmap surface reads its items and puts one in order. On a
 * document the viewer's hub client answers; on the Work tab the page's own
 * session does. Both call the same hub routes (VAN-3036).
 */
import type { RoadmapData, RoadmapLevels, ScheduleData } from '@vantage/layout/core';

/** An item's place among its kind in its lane, as the put verb takes it. */
export type Place = 'first' | 'last' | { readonly before: string } | { readonly after: string };

/** What a read is narrowed to: a map's place opened, or one kind among the items and all below them (VAN-3051); and the field its lanes are read by (VAN-3050). */
export interface Narrowed {
  readonly place?: string;
  readonly level?: string;
  readonly lanes?: string;
}

export interface RoadmapSource {
  read(at?: Narrowed): Promise<RoadmapData>;
  /** Its lanes may be read by a field. */
  readonly laned?: true;
  /** The levels around it, for its level bar; absent where the mount stands outside the tree of parts. */
  levels?(): Promise<RoadmapLevels>;
  /** Finished work alone, a page at a time: `newest`, or the `past.next` of the read before; of one parent's own parts when `parent` names it. */
  past?(cursor: string, at?: Narrowed & { readonly parent?: string }): Promise<RoadmapData>;
  /** Everything finished under an epic, a page at a time. */
  shipped?(epic: string, cursor: string): Promise<RoadmapData>;
  /** Puts an item in its place, in a scope's lineup when `lineup` names one (VAN-3086); answers why when the hub refuses. */
  place(key: string, place: Place, lineup?: string): Promise<string | undefined>;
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

/** The writes that steer running work from the schedule (VAN-5055): work started, a builder nudged. */
export interface Steering {
  /** Starts each item in turn (VAN-3211), with the words the person said; answers why when the hub refuses one, and starts none after it. */
  start(goals: readonly string[], words: string): Promise<string | undefined>;
  /** Tells a builder a line, as its person would. */
  nudge(run: string, text: string): Promise<string | undefined>;
}

/** Reads from the hub with the page's session; `what` names the thing in the words of a failure. */
async function readJson<T>(url: string, q: Readonly<Record<string, string>>, what: string, missing?: string): Promise<T> {
  const asked = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== ''));
  const res = await fetch(`${url}${asked.size ? `?${asked.toString()}` : ''}`, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(res.status === 404 && missing ? missing : (j.message ?? `${what} could not be read (${res.status}).`));
  }
  return (await res.json()) as T;
}

const readSchedule = (api: string, q: Readonly<Record<string, string>>): Promise<ScheduleData> => readJson(`${api}/schedule`, q, 'The schedule');

/** Two queries that must both hold. */
const both = (a: string | undefined, b: string): string => (!a ? b : / or /i.test(a) ? `(${a}) ${b}` : `${a} ${b}`);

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
    async start(goals, words) {
      for (const item of goals) {
        const why = await send(api, csrf, 'PUT', '/items', { item, start: true, words });
        if (why) return why;
      }
      return undefined;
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
    async read({ place } = {}) {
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
  // A roadmap of one kind, or with no kind the items its query names across kinds (VAN-3068).
  const readItems = (q: Readonly<Record<string, string>>): Promise<RoadmapData> => readJson(prefix ? `${api}/kinds/${encodeURIComponent(prefix)}/roadmap` : `${api}/roadmap`, q, 'The items', prefix ? `There is no kind ${prefix} you may read.` : undefined);
  const where = prefix ? { kind: prefix } : space ? { space, mode: 'everything' } : undefined;
  return {
    ...(where ? { schedule: () => readSchedule(api, where), steer: steeringOf(api, csrf) } : {}),
    laned: true,
    read: ({ level, lanes } = {}) => readItems({ ...query, level: level ?? '', lanes: lanes ?? '' }),
    levels: () => readJson(`${api}/roadmap/levels`, { kind: prefix, query: query['query'] ?? '' }, 'The levels'),
    past(cursor, { level, parent, lanes } = {}) {
      if (!parent) return readItems({ ...query, level: level ?? '', lanes: lanes ?? '', past: cursor });
      // One parent's parts of a kind: they are below what is drawn because the parent is.
      if (level) return readJson(`${api}/roadmap`, { query: `kind: ${level} parent: ${parent}`, past: cursor }, 'The parts');
      return readItems({ ...query, query: both(query['query'], `parent: ${parent}`), past: cursor });
    },
    shipped: (epic, cursor) => readJson(`${api}/roadmap`, { query: `epic: ${epic}`, past: cursor }, 'What shipped earlier'),
    date: dateOf(api, csrf),
    one: (key) => readOne(api, key),
    find: (query) => readFind(api, query),
    async place(key, place, lineup) {
      const put = (method: string, path: string, body: unknown): Promise<string | undefined> => send(api, csrf, method, path, body);
      // A lineup's order is the scope's, not the kind's.
      return lineup ? put('POST', `/steering/${encodeURIComponent(lineup)}/lineup`, { item: key, place }) : put('PUT', '/items', { item: key, place });
    },
  };
}
