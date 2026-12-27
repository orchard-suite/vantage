/**
 * Each surface's three budgets (VAN-3123 point 6): its trips to the
 * database, the database's own time, and Vantage's own time, for every
 * page and call with over 1% of people's or agents' load in the load
 * model (`scripts/bench/perf/model.json`), and the request one load of it
 * sends.
 *
 * Trips are counted by `budget.witness.test.ts` on a hub of 20 items and again at
 * 200, with twice the spaces and kinds. What a request asks side by side,
 * in one turn of the event loop, goes in one trip (db/lanes.ts). A trip budget is the surface's count, and it only
 * goes down: a surface that needs fewer fails until its budget is lowered,
 * and one raised above main's fails. A surface that sends more as data
 * grows is on `GROWS` with the part that fixes it; nothing is added there,
 * and each part takes its own surface off. A statement that reads only the
 * facts every process holds fails the same way, with `READS_SHARED`.
 *
 * The two times are read by the speed pass (`scripts/bench/perf/run.ts`)
 * from the hub's own ledger, at one person: the database's own time from
 * its own counters (load/db-own.ts), and Vantage's from the time no part
 * holds. Each starts at an even share of the hub: the busiest hub's
 * database has 4 cores and the hub 2 web processes, and the budgets are
 * cut for 456 requests a second, so a request has 4000 / 456 ms of the
 * database and 2000 / 456 ms of the hub. That rate is a ceiling, reached
 * with every core busy: a request that meets its budgets leaves room only
 * as far as people ask for less than it. The speed bench's trace says how
 * much they ask today and how many the hub could answer. A surface's own
 * may only be lower.
 */

/** One request, as a browser, an agent, or a session's hook sends it. */
export interface Asked {
  readonly path: string;
  readonly method?: 'GET' | 'POST' | 'PUT';
  /** A move inside the app: the page's model as JSON. */
  readonly page?: boolean;
  readonly body?: unknown;
  /** Sent with the agent's token, as an agent calls the API. */
  readonly agent?: boolean;
  /** An agent tool call through the agent door. */
  readonly tool?: { readonly name: string; readonly args: unknown };
  /** Sent the way a session's hooks send it, with its run's key. */
  readonly hook?: boolean;
}

/** What a load acts on in the test's hub. */
export interface At {
  readonly journal: string;
  readonly day: string;
  readonly record: string;
}

export interface CountedSurface {
  /** The load model's name for it. */
  readonly id: string;
  readonly ask: (at: At) => Asked;
}

const page = (path: string): Asked => ({ path, page: true });

export const SURFACES: readonly CountedSurface[] = [
  // People.
  { id: 'today', ask: () => page('/') },
  { id: 'day', ask: (at) => ({ path: `/api/v1/day?sources=all&day=${at.day}` }) },
  { id: 'frame', ask: () => ({ path: '/api/app/frame' }) },
  { id: 'inbox', ask: () => page('/inbox') },
  // Orchestrate: its plans, its work, and its map.
  { id: 'plans', ask: () => page('/orchestrate?tab=plans') },
  { id: 'mine', ask: () => page('/orchestrate?tab=work') },
  { id: 'map', ask: () => page('/orchestrate?tab=map') },
  { id: 'space', ask: () => page('/w/beacon') },
  { id: 'journal', ask: (at) => page(`/w/${at.journal}?tab=journal`) },
  { id: 'item', ask: () => page('/w/beacon/work/BCN-2') },
  { id: 'schedule', ask: () => ({ path: '/api/v1/schedule?space=beacon' }) },
  { id: 'record', ask: (at) => page(`/w/beacon/decisions/${at.record}`) },
  { id: 'document', ask: () => page('/w/beacon/beacon-map') },
  { id: 'thumb', ask: () => ({ path: '/w/beacon/beacon-map/thumb.svg' }) },
  { id: 'space-map', ask: () => ({ path: '/api/v1/workspaces/beacon/map' }) },
  { id: 'comments', ask: () => ({ path: `/api/v1/me/comments?page=${encodeURIComponent('/w/beacon/work/BCN-2')}` }) },
  { id: 'item-history', ask: () => ({ path: '/api/v1/items/BCN-2/history' }) },
  // Agents.
  { id: 'mcp-read', ask: () => ({ path: '/mcp', tool: { name: 'vantage_read', args: { addresses: ['BCN-2'] } } }) },
  { id: 'mcp-find', ask: () => ({ path: '/mcp', tool: { name: 'vantage_find', args: { query: 'Item', in: 'beacon' } } }) },
  { id: 'mcp-patch', ask: () => ({ path: '/mcp', tool: { name: 'vantage_patch', args: { edits: [{ address: 'beacon/beacon-map', op: 'set', path: 'nodes.shop-api.subtitle', value: `service ${crypto.randomUUID().slice(0, 4)}` }] } } }) },
  { id: 'mcp-read-journal', ask: () => ({ path: '/mcp', tool: { name: 'read_journal', args: { outline: true } } }) },
  { id: 'api-mine', ask: () => ({ path: '/api/v1/items?list=mine', agent: true }) },
  { id: 'api-item-notes', ask: () => ({ path: '/api/v1/items/BCN-2/notes', agent: true }) },
  { id: 'api-item', ask: () => ({ path: '/api/v1/items/BCN-2', agent: true }) },
  { id: 'api-text-read', ask: () => ({ path: '/api/v1/text/read?address=BCN-2', agent: true }) },
  { id: 'api-text-list', ask: () => ({ path: '/api/v1/text/list?address=beacon', agent: true }) },
  { id: 'session-beat', ask: () => ({ path: '/api/v1/session/beat', method: 'POST', hook: true, body: { facts: { repository: 'github.com/example/app', branch: 'main', commit: 'abc1234', uncommitted: 0 }, seat: { machine: 'laptop-1', app: 'claude-code' } } }) },
  { id: 'session-pulse', ask: () => ({ path: '/api/v1/session/pulse', method: 'POST', hook: true, body: { seconds: [[Math.floor(Date.now() / 1000), 3]] } }) },
];

/** The requests a second the budgets are cut for: every core busy at it, so it sits well past what 200 people ask. */
const RATE = 456;
/** The busiest hub as it is deployed: its database's cores and its web processes. The speed bench runs its own to this shape. */
export const DEPLOYED = { dbCores: 4, webs: 2 } as const;
const share = (cores: number): number => Math.round(((cores * 1000) / RATE) * 10) / 10;

/** A surface's three budgets for one load. */
export interface Budgets {
  /** The most trips to the database. */
  readonly trips: number;
  /** The most ms the database itself may spend on it. */
  readonly dbMs: number;
  /** The most ms of Vantage's own code. */
  readonly ownMs: number;
}

/** The even share of the bar, each surface's two times unless it sets its own lower. */
export const EVEN: Omit<Budgets, 'trips'> = { dbMs: share(DEPLOYED.dbCores), ownMs: share(DEPLOYED.webs) };

const at = (trips: number): Budgets => ({ trips, ...EVEN });

/** Each surface's budgets. */
export const BUDGETS: Readonly<Record<string, Budgets>> = {
  today: at(4),
  day: at(3),
  frame: at(4),
  inbox: at(12),
  plans: at(5),
  mine: at(5),
  map: at(5),
  space: at(8),
  journal: at(4),
  item: at(20),
  schedule: at(8),
  record: at(16),
  document: at(7),
  thumb: at(6),
  'space-map': at(14),
  comments: at(2),
  'item-history': at(3),
  'mcp-read': at(10),
  'mcp-find': at(27),
  'mcp-patch': at(37),
  'mcp-read-journal': at(2),
  'api-mine': at(3),
  'api-item-notes': at(3),
  'api-item': at(3),
  'api-text-read': at(5),
  'api-text-list': at(20),
  'session-beat': at(2),
  'session-pulse': at(2),
};

/** The surfaces that send more as data grows today, each with the part that fixes it. None does. */
export const GROWS: Readonly<Record<string, string>> = {};

/**
 * The surfaces that still read a fact every process holds (the kinds, the
 * scope tree, the spaces, the teams, and the grants, shared/held.ts) from
 * the database, each with the part that fixes it. Nothing is added here,
 * and each part takes its own surface off.
 */
export const READS_SHARED: Readonly<Record<string, string>> = {};
