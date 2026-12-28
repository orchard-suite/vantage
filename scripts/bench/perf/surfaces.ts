/**
 * Every surface a person or an agent waits on (VAN-0012), as data: what
 * it is, the ledger routes that count its loads (so the load model weighs
 * it), and the requests one load makes, in the order a browser or an
 * agent waits on them. Each step is a group of requests sent at once, and
 * a step waits on the one before, so a load's time is the page's whole
 * time, waterfall included.
 *
 * A feature adds nothing here (VAN-0020): the speed analysis adds each
 * surface its ledger shows and this list misses, held to the bar unless
 * `budgets.ts` sets it a tighter budget.
 */

/** Who a load is made for: a person in a browser, or an agent through the API or MCP. */
export type Who = 'person' | 'agent';

/** One request of a load. */
export interface Ask {
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly path: string;
  /** A move inside the app: the page's model as JSON, the way the app asks for it. */
  readonly page?: boolean;
  /** A first open: the page as HTML, with the frame. */
  readonly html?: boolean;
  readonly body?: unknown;
  /** A body made from the answer to the step before, for a write on what that step made, such as starting the item it filed. */
  readonly after?: (answer: Readonly<Record<string, unknown>>) => unknown;
  /** Sent as the organization's admin, for a page only an admin opens. */
  readonly admin?: boolean;
  /** An MCP tool call, sent as the person's agent with their token. */
  readonly tool?: { readonly name: string; readonly args: unknown };
  /** A body sent as it is, with its own content type, such as a picture. */
  readonly raw?: { readonly type: string; readonly text: string };
  /** Sent the way a session's hooks send it: the agent's own token, naming the session's run (VAN-3167). */
  readonly session?: boolean;
}

/** What a load acts on, found on the hub for each person before a run. */
export interface Subject {
  readonly email: string;
  /** The organization's admin. */
  readonly admin: string;
  readonly workspace: string;
  /** An item the person owns or holds. */
  readonly item: string;
  /** A roadmap item with parts under it, as `<workspace>/work/<key>`. */
  readonly roadmap: string;
  /** A service document, by its slug: the workspace's own, or another space's when it holds none. */
  readonly document: string;
  /** The workspace that holds `document`. */
  readonly documentSpace: string;
  /** A decision record: the workspace's own, or another space's when its registry holds none. */
  readonly record: string;
  /** The workspace whose registry holds `record`. */
  readonly recordSpace: string;
  readonly registry: string;
  /** A program the hub lists: the one most made-up items serve, where the hub lists it. */
  readonly program: string;
  /** A word from the person's own item, for search. */
  readonly word: string;
  readonly day: string;
  /** A space that keeps a journal: the person's own. */
  readonly journal: string;
  /** A position a little behind the head of the hub's changes, where a service that polls them reads from. */
  readonly changesAfter: number;
  /** Another item the person may link `item` to. */
  readonly other: string;
  /** A move open on `item` with nothing more asked, and the move that takes it back. */
  readonly move: { readonly to: string; readonly back: string } | null;
  /** The address of `item`'s kind, where a new item and its order are made. */
  readonly kind: string;
}

export interface Surface {
  readonly id: string;
  readonly name: string;
  readonly who: Who;
  /** The load ledger's routes (or `tool <name>`) that count this surface's loads; a route two surfaces name is split evenly between them, since the ledger cannot tell their calls apart. */
  readonly routes: readonly string[];
  /** Routes a load makes the hub answer that never count its loads, such as the shared host's frames, hundreds to one message and sent by the host, not the person. Timed and held to the budgets with the routes; never weighed in the mix. */
  readonly carries?: readonly string[];
  /** Changes something: run at every level, but never by the prober more than its share. */
  readonly writes?: boolean;
  /** Runs at its own named rate beside the people, never in their mix or by the prober: work too heavy to send at a person's pace. */
  readonly paced?: boolean;
  /** A chat sent and its answer streamed back (chat.ts), not requests in steps: every person keeps one open and sends at a chatting pace, beside the mix and never by the prober. */
  readonly chat?: boolean;
  readonly steps: (s: Subject) => readonly (readonly Ask[])[];
}

const page = (path: string): Ask => ({ method: 'GET', path, page: true });
const get = (path: string): Ask => ({ method: 'GET', path });
const post = (path: string, body: unknown): Ask => ({ method: 'POST', path, body });
const hook = (path: string, body: unknown): Ask => ({ method: 'POST', path, body, session: true });
const tool = (name: string, args: unknown): Ask => ({ method: 'POST', path: '/mcp', tool: { name, args } });
const enc = encodeURIComponent;

export const SURFACES: readonly Surface[] = [
  // The home, opened fresh: the page with its frame as HTML, then the timeline's two reads at once (the app's day widget).
  { id: 'today-open', name: 'Today, opened fresh, with its timeline', who: 'person', routes: [], steps: (s) => [[{ method: 'GET', path: '/', html: true }], [get(`/api/v1/day?sources=own&day=${s.day}`), get(`/api/v1/day?sources=all&day=${s.day}`)]] },
  { id: 'today', name: 'Today, with its timeline', who: 'person', routes: ['GET /'], steps: (s) => [[page('/')], [get(`/api/v1/day?sources=own&day=${s.day}`), get(`/api/v1/day?sources=all&day=${s.day}`)]] },
  { id: 'day', name: 'The timeline alone', who: 'person', routes: ['GET /api/v1/day'], steps: (s) => [[get(`/api/v1/day?sources=all&day=${s.day}`)]] },
  { id: 'frame', name: 'The frame: rail, spaces, and counts', who: 'person', routes: ['GET /api/app/frame'], steps: () => [[get('/api/app/frame')]] },
  { id: 'inbox', name: 'Inbox', who: 'person', routes: ['GET /inbox'], steps: () => [[page('/inbox')]] },
  { id: 'plans', name: "Orchestrate's Plans tab", who: 'person', routes: ['GET /orchestrate'], steps: () => [[page('/orchestrate?tab=plans')]] },
  { id: 'mine', name: "Orchestrate's Work tab", who: 'person', routes: ['GET /orchestrate'], steps: () => [[page('/orchestrate?tab=work')]] },
  // The map draws from the page; the epic lines under it read the board after.
  { id: 'map', name: "Orchestrate's map", who: 'person', routes: ['GET /orchestrate'], steps: () => [[page('/orchestrate?tab=map')]] },
  { id: 'space', name: "A space's overview", who: 'person', routes: ['GET /w/:workspace'], steps: (s) => [[page(`/w/${s.workspace}`)]] },
  { id: 'board', name: "A space's work board", who: 'person', routes: [], steps: (s) => [[page(`/w/${s.workspace}?tab=work`)]] },
  { id: 'journal', name: "A space's journal", who: 'person', routes: ['GET /api/v1/workspaces/:workspace/journal/:day'], steps: (s) => [[page(`/w/${s.journal}?tab=journal`)]] },
  { id: 'insights', name: "A space's insights", who: 'person', routes: [], steps: (s) => [[page(`/w/${s.workspace}?tab=analytics`)]] },
  { id: 'item', name: 'An item', who: 'person', routes: ['GET /w/:workspace/work/:key'], steps: (s) => [[page(`/w/${s.workspace}/work/${s.item}`)]] },
  { id: 'plan', name: "A roadmap item's plan", who: 'person', routes: ['GET /w/:workspace/work/:key/plan', 'GET /api/v1/kinds/:prefix/roadmap'], steps: (s) => [[page(`/w/${s.roadmap}/plan`)]] },
  { id: 'schedule', name: "A space's schedule", who: 'person', routes: ['GET /api/v1/schedule'], steps: (s) => [[get(`/api/v1/schedule?space=${s.workspace}`)]] },
  { id: 'goals', name: 'Goals', who: 'person', routes: ['GET /goals'], steps: () => [[page('/goals')]] },
  { id: 'space-goals', name: "A space's goals", who: 'person', routes: ['GET /w/:workspace/goals'], steps: (s) => [[page(`/w/${s.workspace}/goals`)]] },
  { id: 'floor', name: "At work now: agents at work", who: 'person', routes: ['GET /orchestrate/today'], steps: () => [[get('/orchestrate/today')]] },
  { id: 'program', name: 'A program', who: 'person', routes: ['GET /program/:scope'], steps: (s) => [[page(`/program/${enc(s.program)}`)]] },
  { id: 'library', name: 'Library', who: 'person', routes: ['GET /library'], steps: () => [[page('/library')]] },
  { id: 'search', name: 'Search', who: 'person', routes: ['GET /search', 'GET /api/v1/search'], steps: (s) => [[page(`/search?q=${enc(s.word)}`)]] },
  { id: 'records', name: "A space's records", who: 'person', routes: ['GET /w/:workspace/records'], steps: (s) => [[page(`/w/${s.workspace}/records`)]] },
  { id: 'record', name: 'A decision record', who: 'person', routes: ['GET /w/:workspace/decisions/:ref'], steps: (s) => [[page(`/w/${s.recordSpace}/decisions/${s.record}`)]] },
  // A document: the page, then the viewer's bundle.
  { id: 'document', name: 'A document', who: 'person', routes: ['GET /w/:workspace/:doc'], steps: (s) => [[page(`/w/${s.documentSpace}/${s.document}`)], [get(`/w/${s.documentSpace}/${s.document}/api/bundle`)]] },
  { id: 'space-map', name: "A space's map", who: 'person', routes: ['GET /api/v1/workspaces/:workspace/map', 'GET /w/:workspace/map'], steps: (s) => [[get(`/api/v1/workspaces/${s.workspace}/map`)]] },
  { id: 'space-settings', name: "A space's settings", who: 'person', routes: ['GET /settings/spaces/:workspace'], steps: (s) => [[page(`/settings/spaces/${s.workspace}`)]] },
  // The Control room; the admin console's overview sends here (VAN-5048), so its old route counts too.
  { id: 'hub', name: 'The Control room', who: 'person', routes: ['GET /hub', 'GET /admin'], steps: () => [[{ ...page('/hub'), admin: true }]] },
  // The Health room, and its numbers as agents read them (VAN-5048 point 4).
  { id: 'health', name: 'The Health room', who: 'person', routes: ['GET /admin/health', 'GET /admin/load'], steps: () => [[{ ...page('/admin/health'), admin: true }]] },
  { id: 'api-load', name: "API: the hub's load", who: 'agent', routes: ['GET /api/v1/admin/load'], steps: () => [[{ ...get('/api/v1/admin/load?hours=24'), admin: true }]] },
  { id: 'thumb', name: "A document's thumbnail", who: 'person', routes: ['GET /w/:workspace/:doc/thumb.svg'], steps: (s) => [[get(`/w/${s.documentSpace}/${s.document}/thumb.svg`)]] },
  { id: 'comments', name: 'My comments', who: 'person', routes: ['GET /api/v1/me/comments'], steps: (s) => [[get(`/api/v1/me/comments?page=${enc(`/w/${s.workspace}/work/${s.item}`)}`)]] },
  { id: 'item-history', name: "An item's history", who: 'person', routes: ['GET /api/v1/items/:item/history'], steps: (s) => [[get(`/api/v1/items/${s.item}/history`)]] },
  { id: 'note', name: 'A note on an item', who: 'person', routes: ['POST /api/v1/items/:item/notes'], writes: true, steps: (s) => [[{ method: 'POST', path: `/api/v1/items/${s.item}/notes`, body: { text: 'A note from the bench.' } }]] },

  // Agents: the MCP tools and the API routes agents call most.
  { id: 'mcp-read', name: 'MCP: read an item', who: 'agent', routes: ['tool vantage_read'], steps: (s) => [[tool('vantage_read', { addresses: [s.item] })]] },
  { id: 'mcp-find', name: 'MCP: find words in a space', who: 'agent', routes: ['tool vantage_find'], steps: (s) => [[tool('vantage_find', { query: s.word, in: s.workspace })]] },
  { id: 'mcp-outline', name: 'MCP: outline a space', who: 'agent', routes: ['tool vantage_outline'], steps: (s) => [[tool('vantage_outline', { address: s.workspace })]] },
  { id: 'mcp-path', name: 'MCP: the path to an item', who: 'agent', routes: [], steps: (s) => [[tool('vantage_read', { addresses: [`${s.item}#path`] })]] },
  { id: 'mcp-program', name: 'MCP: read a program', who: 'agent', routes: [], steps: (s) => [[tool('vantage_read', { addresses: [`program/${s.program}`] })]] },
  { id: 'mcp-queue', name: 'MCP: the queue', who: 'agent', routes: ['tool vantage_queue'], steps: () => [[tool('vantage_tool', { tool: 'vantage_queue', arguments: { limit: 5 } })]] },
  { id: 'mcp-item', name: 'MCP: note on an item', who: 'agent', routes: ['tool vantage_item'], writes: true, steps: (s) => [[tool('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: s.item, note: 'A note from the bench agent.' }] } })]] },
  { id: 'mcp-record', name: 'MCP: read a record', who: 'agent', routes: [], steps: (s) => [[tool('vantage_read', { addresses: [s.record] })]] },
  { id: 'mcp-patch', name: 'MCP: patch a document', who: 'agent', routes: ['tool vantage_patch', 'tool vantage_write'], writes: true, steps: (s) => [[tool('vantage_patch', { edits: [{ address: `${s.documentSpace}/${s.document}`, op: 'set', path: 'nodes.api.name', value: `API ${Date.now() % 1000}` }] })]] },
  { id: 'api-mine', name: "API: a person's work", who: 'agent', routes: ['GET /api/v1/items'], steps: () => [[get('/api/v1/items?list=mine')]] },
  { id: 'api-item-notes', name: "API: an item's notes", who: 'agent', routes: ['GET /api/v1/items/:item/notes'], steps: (s) => [[get(`/api/v1/items/${s.item}/notes`)]] },
  { id: 'api-item', name: 'API: an item', who: 'agent', routes: ['GET /api/v1/items/:item'], steps: (s) => [[get(`/api/v1/items/${s.item}`)]] },
  { id: 'api-text-read', name: 'API: read text', who: 'agent', routes: ['GET /api/v1/text/read'], steps: (s) => [[get(`/api/v1/text/read?address=${s.item}`)]] },
  // The saves that keeping facts makes heavier (VAN-3123): a move there and back, a link made and taken away, a claim, and an order opened on a new item.
  { id: 'api-move', name: 'API: move an item and back', who: 'agent', routes: ['POST /api/v1/items/:item/move'], writes: true, steps: (s) => (s.move ? [[post(`/api/v1/items/${s.item}/move`, { to: s.move.to })], [post(`/api/v1/items/${s.item}/move`, { to: s.move.back })]] : [[get(`/api/v1/items/${s.item}/moves`)]]) },
  { id: 'api-link', name: 'API: link two items, and take it away', who: 'agent', routes: ['POST /api/v1/items/:item/links'], writes: true, steps: (s) => [[post(`/api/v1/items/${s.item}/links`, { rel: 'relates', target: s.other })], [post(`/api/v1/items/${s.item}/links`, { rel: 'relates', target: s.other, remove: true })]] },
  { id: 'mcp-claim', name: 'MCP: take an item', who: 'agent', routes: ['tool vantage_item'], writes: true, steps: (s) => [[tool('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: s.item, claim: true }] } })]] },
  { id: 'api-order', name: 'API: open an order on a new item', who: 'agent', routes: ['PUT /api/v1/items'], writes: true, steps: (s) => [[{ method: 'PUT', path: '/api/v1/items', body: { kind: s.kind, title: `Bench order ${Date.now() % 100_000}`, labels: { type: 'story' } } }], [{ method: 'PUT', path: '/api/v1/items', after: (a) => ({ item: a['key'], start: 'anyway' }) }]] },
  { id: 'api-text-list', name: 'API: outline a space', who: 'agent', routes: ['GET /api/v1/text/list'], steps: (s) => [[get(`/api/v1/text/list?address=${s.workspace}`)]] },
  // A session's hooks: its beat, its pulse, and its stack of instructions as it starts.
  { id: 'session-beat', name: "A session's beat", who: 'agent', routes: ['POST /api/v1/session/beat'], writes: true, steps: () => [[hook('/api/v1/session/beat', { facts: { repository: 'github.com/example/app', branch: 'main', commit: 'abc1234', uncommitted: 0 }, seat: { machine: 'bench', app: 'claude-code' } })]] },
  { id: 'session-pulse', name: "A session's pulse", who: 'agent', routes: ['POST /api/v1/session/pulse'], writes: true, steps: () => [[hook('/api/v1/session/pulse', { seconds: [[Math.floor(Date.now() / 1000), 3]] })]] },
  { id: 'me-stack', name: "A session's stack of instructions", who: 'agent', routes: ['GET /api/v1/me/stack'], steps: () => [[get('/api/v1/me/stack')]] },
  { id: 'session-turn', name: "A session's turn begins", who: 'agent', routes: ['POST /api/v1/session/turn'], writes: true, steps: () => [[hook('/api/v1/session/turn', { turn: 'agent' })]] },
  { id: 'session-stop', name: "A session's turn ends", who: 'agent', routes: ['POST /api/v1/session/stop'], writes: true, steps: () => [[hook('/api/v1/session/stop', {})]] },
  { id: 'session-name', name: 'A session takes its name', who: 'agent', routes: ['POST /api/v1/session/name'], writes: true, steps: () => [[hook('/api/v1/session/name', { title: 'Bench a session' })]] },
  { id: 'session-spend', name: "A session's spend", who: 'agent', routes: ['POST /api/v1/session/spend'], writes: true, steps: () => [[hook('/api/v1/session/spend', { usage: [{ model: 'claude-opus-5-5', input: 1200, cacheWrite: 800, cacheRead: 40_000, output: 600 }], peak: 60_000 })]] },
  { id: 'session-end', name: 'A session closes', who: 'agent', routes: ['POST /api/v1/session/end'], writes: true, steps: () => [[hook('/api/v1/session/end', {})]] },
  { id: 'journal-turn', name: 'A finished turn sent to the journal', who: 'agent', routes: ['POST /api/v1/journal/turns'], writes: true, steps: () => { const at = new Date().toISOString(); return [[post('/api/v1/journal/turns', { source: 'laptop', conversation: 'bench', startedAt: at, endedAt: at, prompt: `Bench prompt ${Date.now() % 100_000}`, messages: ['A line from the bench.'] })]]; } },
  // The journal contract's tools (VAN-5015).
  { id: 'mcp-read-journal', name: "MCP: read the day's journal", who: 'agent', routes: ['tool read_journal'], steps: () => [[tool('read_journal', { outline: true })]] },
  { id: 'mcp-write-journal', name: "MCP: write the day's journal", who: 'agent', routes: ['tool write_journal'], writes: true, steps: () => [[tool('write_journal', { edits: [{ old: '', new: `## Bench ${Date.now() % 100_000}\n\nA line from the bench.\n` }] })]] },
  { id: 'mcp-read-page', name: 'MCP: read an ops page', who: 'agent', routes: ['tool read_page'], steps: () => [[tool('read_page', { path: 'projects/bench.md' })]] },
  { id: 'mcp-write-page', name: 'MCP: write an ops page', who: 'agent', routes: ['tool write_page'], writes: true, steps: () => [[tool('write_page', { path: 'projects/bench.md', edits: [{ old: '', new: `## Bench ${Date.now() % 100_000}\n\nA line from the bench.\n` }] })]] },
  { id: 'mcp-validate', name: 'MCP: validate a document', who: 'agent', routes: ['tool vantage_validate'], steps: (s) => [[tool('vantage_validate', { address: `${s.documentSpace}/${s.document}` })]] },
  // A bulk redraw: a new space icon re-renders every document in the space, so it is timed at its own rate (`--redraws`).
  { id: 'redraw', name: 'A bulk redraw of a space', who: 'person', routes: [], writes: true, paced: true, steps: (s) => [[{ method: 'PUT', path: `/api/v1/workspaces/${s.workspace}/icons/bench/mark`, raw: { type: 'image/svg+xml', text: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="${1 + (Date.now() % 7)}"/></svg>` } }]] },
  // Sprout: a message sent until the first piece of its answer reaches the page, through the shared host's line (ORC-0077).
  { id: 'sprout-list', name: "Sprout: a person's conversations", who: 'person', routes: ['GET /api/sprout/conversations'], steps: () => [[get('/api/sprout/conversations')]] },
  { id: 'sprout-stream', name: "Sprout: an answer's first piece on the page", who: 'person', routes: ['POST /api/sprout/conversations/:id/send'], carries: ['POST /api/v1/shared-host/frames'], writes: true, chat: true, steps: () => [] },
  // Polled by a few of the organization's own services, not by each person's agents, so it carries no weight in a person's mix. A poller reads on from where it stopped, near the head.
  { id: 'api-changes', name: 'API: changes since a mark', who: 'agent', routes: [], steps: (s) => [[get(`/api/v1/changes?after=${s.changesAfter}&limit=50`)]] },
];

/** Every route a surface's load makes the hub answer: the ones that count it, then the ones it carries. */
export const asked = (s: Surface): readonly string[] => [...s.routes, ...(s.carries ?? [])];

export const surface = (id: string): Surface => {
  const s = SURFACES.find((x) => x.id === id);
  if (!s) throw new Error(`no surface ${id}`);
  return s;
};
