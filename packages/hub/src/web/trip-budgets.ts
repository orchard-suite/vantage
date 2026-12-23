/**
 * How many trips to the database each surface may make (VAN-3123 point 6):
 * every page and call with over 1% of people's or agents' load in the load
 * model (`scripts/bench/perf/model.json`), and the request one load of it
 * sends. `budget.test.ts` counts each on a hub of 20 items and again at
 * 200, with twice the spaces and kinds. Until statements share a trip, a
 * trip is a statement. A budget is the surface's count, and it only goes
 * down: a surface that needs fewer fails until its budget is lowered, and
 * one raised above main's fails. A surface that sends more as data grows
 * is on `GROWS` with the part that fixes it; nothing is added there, and
 * each part takes its own surface off.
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

/** Each surface's most trips to the database in one load. */
export const BUDGETS: Readonly<Record<string, number>> = {
  today: 36,
  day: 22,
  frame: 27,
  inbox: 87,
  space: 35,
  journal: 15,
  item: 59,
  schedule: 41,
  record: 24,
  document: 12,
  thumb: 11,
  'space-map': 25,
  comments: 5,
  'item-history': 14,
  'mcp-read': 40,
  'mcp-find': 179,
  'mcp-patch': 43,
  'mcp-read-journal': 7,
  'api-mine': 6,
  'api-item-notes': 14,
  'api-item': 31,
  'api-text-read': 33,
  'api-text-list': 26,
  'session-beat': 12,
  'session-pulse': 5,
};

/** The surfaces that send more as data grows today, each with the part that fixes it. None does. */
export const GROWS: Readonly<Record<string, string>> = {};
