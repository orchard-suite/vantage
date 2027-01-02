/**
 * The preview hub's panels (VAN-5072): a stand-in for the Orrery reads a
 * panel makes as the person (ORY-5021), over the shop's services, and one
 * dashboard of the Platform space built from panels: numbers across the
 * top, sections that fold, trends a choice at the top picks, Orrery's
 * grid, a dataset over the range (ORY-3012) or a panel's own range, values
 * and counts in words, and the hub's own counts.
 * Every write goes through the hub's API.
 */
import { featuresAnswer } from './preview-seed-crossing.ts';

const CATALOG = 'https://catalog.example.com';
const HOUR = 3_600_000;
const POINTS = 90 * 4;

/** A repeatable wobble, so the preview draws the same pictures each run. */
const wave = (seed: number, i: number): number => Math.sin(seed * 1.7 + i / 9) * 0.5 + Math.sin(seed * 0.3 + i / 2.3) * 0.3 + Math.sin(i * seed) * 0.2;

const SERVICES = [
  { key: 'checkout-api', team: 'Payments', tier: 'Critical', requests: 182_400, errors: 0.42, p95: 210, health: 'on_track' },
  { key: 'refund-settler', team: 'Payments', tier: 'Critical', requests: 21_900, errors: 2.8, p95: 640, health: 'off_track' },
  { key: 'receipts-worker', team: 'Payments', tier: 'High', requests: 64_100, errors: 0.9, p95: 330, health: 'look' },
  { key: 'beacon-hub', team: 'Platform', tier: 'High', requests: 98_700, errors: 0.2, p95: 140, health: 'on_track' },
  { key: 'store-sync', team: 'Stores', tier: 'High', requests: 47_300, errors: 1.4, p95: 480, health: 'look' },
  { key: 'label-printer-bridge', team: 'Stores', tier: 'Standard', requests: 12_800, errors: 0.6, p95: 260, health: 'on_track' },
  { key: 'price-cache', team: 'Platform', tier: 'Standard', requests: 240_100, errors: 0.1, p95: 35, health: 'on_track' },
  { key: 'inventory-feed', team: 'Stores', tier: 'Standard', requests: 30_600, errors: 0.7, p95: 390, health: 'on_track' },
].map((s, n) => {
  const now = Date.now() - (Date.now() % (6 * HOUR));
  const trend = (base: number, spread: number) => ({ points: Array.from({ length: POINTS }, (_, i) => ({ at: new Date(now - (POINTS - 1 - i) * 6 * HOUR).toISOString(), value: Math.max(0, Math.round((base + wave(n + 1, i) * spread) * 100) / 100) })) });
  return { ...s, failure_trend: { ...trend(s.errors, s.errors * 0.6), unit: '%' }, latency_trend: { ...trend(s.p95, s.p95 * 0.25), unit: 'ms' } };
});

const FIELDS = [
  { id: 'title', title: 'Service', type: 'string' },
  { id: 'team', title: 'Team', type: 'string' },
  { id: 'tier', title: 'Tier', type: 'enum' },
  { id: 'health', title: 'Health', type: 'light' },
  { id: 'requests', title: 'Requests today', type: 'number' },
  { id: 'errors', title: 'Error rate', type: 'number' },
  { id: 'p95', title: 'Slowest 5%, ms', type: 'number' },
  { id: 'failure_trend', title: 'Failure rate', type: 'trend' },
  { id: 'latency_trend', title: 'Latency', type: 'trend' },
];
const KIND: Readonly<Record<string, string>> = { number: 'number', light: 'light', trend: 'trend' };
const valueOf = (s: (typeof SERVICES)[number], id: string): unknown => (id === 'title' ? s.key : (s as Record<string, unknown>)[id] ?? null);

const CALLERS = ['Sprout', 'Code review', 'Support desk', 'Reports'];
/** The AI gateway's requests by caller, for as far back as a range asks: a day each, or a week each past 90 days, as Orrery picks the step. */
function gateway(fromMs: number): unknown[][] {
  const rows: unknown[][] = [];
  const day = 86_400_000;
  const today = Date.now() - (Date.now() % day);
  const step = Date.now() - fromMs > 90 * day ? 7 * day : day;
  for (let t = Math.max(fromMs - (fromMs % day), today - 365 * day); t <= today; t += step)
    CALLERS.forEach((c, k) => rows.push([new Date(t).toISOString(), c, Math.round(((4 - k) * 900 + wave(k + 2, t / day) * 400 + (t - (today - 365 * day)) / day * (4 - k) * 3) * (step / day))]));
  return rows;
}
const GATEWAY_COLUMNS = [
  { id: 'at', title: 'Day', kind: 'datetime' },
  { id: 'caller', title: 'Caller' },
  { id: 'requests', title: 'Requests', kind: 'number' },
];

/** A week of deploys by how each ended and by team, and two yes or no questions whose fields say which answer is good, as tables. */
const WEEK: Readonly<Record<string, readonly number[]>> = { Success: [14, 18, 12, 21, 16, 5, 4], Failed: [2, 1, 4, 2, 3, 0, 1], Payments: [6, 8, 5, 9, 7, 2, 1], Platform: [5, 6, 4, 7, 5, 2, 2], Stores: [5, 5, 7, 7, 7, 1, 2] };
const week = (names: readonly string[]): unknown[][] => names.flatMap((name) => WEEK[name]!.map((n, i) => [new Date(Date.now() - (6 - i) * 24 * HOUR).toISOString().slice(0, 10), name, n]));
const TABLES: Readonly<Record<string, { readonly title: string; readonly columns: readonly Record<string, unknown>[]; readonly rows: () => unknown[][] }>> = {
  deploy_results: { title: 'Deploys by result', columns: [{ id: 'day', title: 'Day' }, { id: 'result', title: 'Result' }, { id: 'deploys', title: 'Deploys', kind: 'number' }], rows: () => week(['Success', 'Failed']) },
  deploy_teams: { title: 'Deploys by team', columns: [{ id: 'day', title: 'Day' }, { id: 'team', title: 'Team' }, { id: 'deploys', title: 'Deploys', kind: 'number' }], rows: () => week(['Payments', 'Platform', 'Stores']) },
  owned_services: { title: 'Services with an owner', columns: [{ id: 'owned', title: 'Has an owner', kind: 'boolean', colors: { true: 'green', false: 'red' } }, { id: 'services', title: 'Services', kind: 'number' }], rows: () => [[true, 41], [false, 9]] },
  failed_changes: { title: 'Changes that failed', columns: [{ id: 'failed', title: 'The change failed', kind: 'boolean', colors: { true: 'red', false: 'green' } }, { id: 'changes', title: 'Changes', kind: 'number' }], rows: () => [[false, 90], [true, 13]] },
};

/** A span such as `720h` or `30d` back from now. */
const spanMs = (v: string | undefined): number => {
  const m = /^(\d+)([hd])$/.exec(v ?? '');
  return m ? Number(m[1]) * (m[2] === 'h' ? HOUR : 24 * HOUR) : 30 * 24 * HOUR;
};

interface Asked {
  readonly sources: readonly { readonly blueprint: string; readonly search?: string }[];
  readonly columns?: readonly string[];
  readonly view?: {
    readonly sort?: readonly { readonly column: string; readonly desc?: boolean }[];
    readonly group?: readonly string[];
    readonly totals?: Readonly<Record<string, string>>;
  };
  readonly range?: { readonly from?: string };
}

type Service = (typeof SERVICES)[number];

/** Each total Orrery adds a column up by, over the services it covers. */
function totalsOf(list: readonly Service[], totals: Readonly<Record<string, string>>): Record<string, number | null> {
  return Object.fromEntries(
    Object.entries(totals).map(([id, how]) => {
      const ns = list.map((s) => Number(valueOf(s, id))).filter((n) => Number.isFinite(n));
      if (!ns.length) return [id, null];
      const sum = ns.reduce((a, b) => a + b, 0);
      return [id, how === 'avg' ? sum / ns.length : how === 'min' ? Math.min(...ns) : how === 'max' ? Math.max(...ns) : how === 'count' ? ns.length : sum];
    }),
  );
}

/** Orrery's nested groups: one for each value of the first column, its count and totals, and the next column's groups inside it. */
function groupsOf(list: readonly Service[], by: readonly string[], totals: Readonly<Record<string, string>>): unknown[] {
  const [column, ...rest] = by;
  if (!column) return [];
  const values = [...new Set(list.map((s) => valueOf(s, column)))];
  return values.map((v) => {
    const inside = list.filter((s) => valueOf(s, column) === v);
    return { column, value: v === null ? null : String(v), count: inside.length, totals: totalsOf(inside, totals), ...(rest.length ? { groups: groupsOf(inside, rest, totals) } : {}) };
  });
}

function query(a: Asked, limit: number): Response {
  const src = a.sources[0]!;
  if (src.blueprint === '$data:gateway_requests') {
    const rows = gateway(Date.now() - spanMs(a.range?.from));
    return Response.json({ columns: GATEWAY_COLUMNS.map((c) => ({ ...c, from: src.blueprint })), rows: rows.slice(0, limit).map((values, i) => ({ key: `g${i}`, values })), kept: rows.length, shown: Math.min(limit, rows.length), counts: {}, truncated: false });
  }
  const table = TABLES[src.blueprint.replace('$data:', '')];
  if (table) {
    const rows = table.rows();
    return Response.json({ columns: table.columns.map((c) => ({ ...c, from: src.blueprint })), rows: rows.map((values, i) => ({ key: `t${i}`, values })), kept: rows.length, shown: rows.length, counts: {}, truncated: false });
  }
  const ids = a.columns?.length ? a.columns : FIELDS.map((f) => f.id);
  const cols = ids.map((id) => FIELDS.find((f) => f.id === id) ?? { id, title: id, type: 'string' });
  let list = SERVICES.filter((s) => !src.search || s.key.includes(src.search));
  const sort = a.view?.sort?.[0];
  if (sort) list = [...list].sort((x, y) => (Number(valueOf(x, sort.column)) - Number(valueOf(y, sort.column))) * (sort.desc ? -1 : 1));
  const totals = a.view?.totals ?? {};
  const added = a.view?.group?.length || Object.keys(totals).length ? { groups: groupsOf(list, a.view?.group ?? [], totals), totals: totalsOf(list, totals) } : {};
  return Response.json({ columns: cols.map((c) => ({ id: c.id, title: c.title, from: 'service', ...(KIND[c.type] ? { kind: KIND[c.type] } : {}) })), rows: list.slice(0, limit).map((s) => ({ blueprint: 'service', key: s.key, values: ids.map((id) => valueOf(s, id)) })), kept: list.length, shown: Math.min(limit, list.length), counts: { service: list.length }, truncated: false, ...added });
}

/** What the catalog says around one service, for its page on the hub: its health, what it is tied to, and its changes, newest first. */
function around(s: Service): Record<string, unknown> {
  const ago = (hours: number): string => new Date(Date.now() - hours * HOUR).toISOString();
  const tie = (relation: string, title: string, key: string, more: Record<string, unknown> = {}) => ({ relation, title, target: { blueprint: 'service', key }, targetTitle: key, ...more });
  const others = SERVICES.filter((x) => x.team === s.team && x !== s);
  return {
    status: s.health === 'on_track' ? { level: 'green', reasons: [] } : { level: s.health === 'look' ? 'amber' : 'red', reasons: [`Error rate is ${s.errors}%`] },
    outgoing: [tie('calls', 'Calls', 'price-cache'), tie('calls', 'Calls', 'store-sync')],
    incoming: others.map((x) => tie('calls', 'Called by', x.key, { declaredOn: 'service' })),
    changes: [
      ...[1, 2, 3, 4, 5].map((h) => ({ at: ago(h), kind: 'entity.updated', source: 'telemetry', detail: { fields: ['requests', 'errors', 'p95'] } })),
      { at: ago(20), kind: 'entity.light', source: 'telemetry', detail: { field: 'errors', from: 'on_track', to: s.health } },
      { at: ago(51), kind: 'entity.updated', source: 'orrery', detail: { fields: ['tier'] } },
      { at: ago(24 * 40), kind: 'entity.created', source: 'orrery' },
    ],
  };
}

/** What a blank in a prompt offers: projects on a forge, and the pipelines of the first. */
const PROJECTS = ['Comet - Test Automation', 'Comet API', 'Comet Company Site', 'Comet Data', 'Comet Labels', 'Comet Price Feed', 'Comet Receipts', 'Comet Stores', 'Comet Till', 'Beacon', 'Harbor'];
const PIPELINES = ['checkout-api-tests', 'nightly-ui-tests', 'store-sync-tests'];
const FORGE = 'https://forge.example.com';
function offered(ask: URLSearchParams): Response | undefined {
  const kind = ask.get('blueprint');
  if (kind !== 'project' && kind !== 'pipeline') return undefined;
  const only = (JSON.parse(ask.get('filter') ?? '{"and":[]}') as { and: { value?: string; relatedTo?: string }[] }).and;
  const all = kind === 'project' ? PROJECTS : only.some((o) => o.relatedTo && o.relatedTo !== `project:${PROJECTS[0]}`) ? [] : PIPELINES;
  const found = all.filter((name) => only.every((o) => !o.value || name.toLowerCase().includes(o.value))).sort();
  return Response.json({ entities: found.slice(0, Number(ask.get('limit'))).map((name) => ({ blueprint: kind, key: name, title: name, fields: { url: `${FORGE}/${encodeURIComponent(name)}` } })), total: found.length });
}

/** A stand-in for the reads a panel makes of the catalog as the person; anything else goes to the next stand-in. */
export function panelsEndpoint(next: typeof fetch): typeof fetch {
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
      if (url.origin !== CATALOG) return next(input, init);
      const p = url.pathname;
      if (p === '/v1/blueprints') return Response.json({ blueprints: [{ id: 'service', title: 'Service' }], counts: { service: SERVICES.length }, held: {}, layout: {}, adminOnly: [] });
      if (p === '/v1/blueprints/service') return Response.json({ id: 'service', title: 'Service', fields: FIELDS });
      if (p === '/v1/datasets') return Response.json({ datasets: [{ id: 'gateway_requests', title: 'AI gateway requests', columns: GATEWAY_COLUMNS.map(({ id, title }) => ({ id, title, type: id === 'requests' ? 'number' : 'string' })), fresh: 'live', range: { last: '30d', step: '1d' } }, ...Object.entries(TABLES).map(([id, t]) => ({ id, title: t.title, columns: t.columns.map((c) => ({ id: c['id'], title: c['title'], type: c['kind'] ?? 'string' })), fresh: 'live' }))] });
      if (p === '/v1/query' && init?.method === 'POST' && String(init.body ?? '').includes('"agent_run"')) return next(input, init);
      const features = p === '/v1/query' && init?.method === 'POST' ? featuresAnswer(JSON.parse(String(init.body ?? '{}')) as Asked) : undefined;
      if (features) return features;
      if (p === '/v1/query' && init?.method === 'POST') return query(JSON.parse(String(init.body ?? '{}')) as Asked, Number(url.searchParams.get('limit') ?? 25));
      const offers = p === '/v1/entities' ? offered(url.searchParams) : undefined;
      if (offers) return offers;
      if (p === '/v1/entities' && url.searchParams.get('blueprint') === 'service') {
        const share = (field: 'team' | 'tier') => ({ buckets: Object.entries(SERVICES.reduce<Record<string, number>>((m, s) => ({ ...m, [s[field]]: (m[s[field]] ?? 0) + 1 }), {})).map(([value, count]) => ({ value, label: value, count })), other: 0 });
        if (url.searchParams.get('distribution') === 'only') return Response.json({ entities: [], total: SERVICES.length, distribution: { 'f:team': share('team'), 'f:tier': share('tier') } });
        const words = url.searchParams.get('q') ?? '';
        const found = SERVICES.filter((s) => s.key.includes(words)).slice(0, Number(url.searchParams.get('limit') ?? 20));
        return Response.json({ entities: found.map((s) => ({ blueprint: 'service', key: s.key, title: s.key })), total: found.length });
      }
      const one = /^\/v1\/entities\/service\/([^/]+)$/.exec(p);
      const s = one && SERVICES.find((x) => x.key === decodeURIComponent(one[1]!));
      if (s) return Response.json({ blueprint: 'service', key: s.key, title: s.key, fields: Object.fromEntries(FIELDS.map((f) => [f.id, valueOf(s, f.id)])), ...around(s) });
      if (p === '/v1/find') return Response.json({ named: SERVICES.filter((x) => x.key.includes(url.searchParams.get('q') ?? '')).map((x) => ({ entity: { blueprint: 'service', key: x.key, title: x.key } })) });
      return next(input, init);
    },
    { preconnect: () => undefined },
  );
}

export async function seedPanels<H>(call: (headers: H, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>, ada: { readonly headers: H }, platform: string): Promise<void> {
  // What people asked about one service, so its page on the hub has requests and work to list.
  const about = ['catalog:service:refund-settler'];
  for (const [kind, title] of [['PAY', 'Refunds over a hundred dollars settle twice'], ['PAY', 'Show a store when its refund will settle']] as const) await call(ada.headers, 'PUT', '/items', { kind, title, about });
  const list = (o: Record<string, unknown> = {}) => ({ list: { blueprints: ['service'], ...o } });
  await call(ada.headers, 'POST', '/dashboards', {
    name: 'Service health',
    workspace: platform,
    range: '30d',
    vars: [{ id: 'services', title: 'Services', blueprint: 'service' }],
    widgets: [
      { kind: 'panel', title: 'Requests today', subtitle: 'Every service, added up', width: '1/4', source: list(), view: { show: 'stat', y: 'requests', total: 'sum' } },
      { kind: 'panel', title: 'Error rate', subtitle: 'Average across services', width: '1/4', source: list(), view: { show: 'gauge', y: 'errors', total: 'avg', unit: '%', max: 5 } },
      { kind: 'panel', title: 'Worst error rates', width: '1/4', source: list({ sort: [{ field: 'errors', desc: true }], fields: ['errors'] }), view: { show: 'list', rows: 4 } },
      { kind: 'panel', title: 'Agent runs', width: '1/4', source: { vantage: 'agent-runs-by-state' }, view: { show: 'donut' } },
      { kind: 'section', title: 'Deploys' },
      { kind: 'panel', title: 'Deploys, by result', width: '1/2', range: '7d', source: { dataset: 'deploy_results' }, view: { show: 'stacked-bars', x: 'day', y: 'deploys', split: 'result' } },
      { kind: 'panel', title: 'Deploys, by team', width: '1/2', range: '7d', source: { dataset: 'deploy_teams' }, view: { show: 'stacked-bars', x: 'day', y: 'deploys', split: 'team' } },
      { kind: 'panel', title: 'Has an owner?', width: '1/2', source: { dataset: 'owned_services' }, view: { show: 'donut', x: 'owned', y: 'services' } },
      { kind: 'panel', title: 'Did the change fail?', width: '1/2', source: { dataset: 'failed_changes' }, view: { show: 'donut', x: 'failed', y: 'changes' } },
      { kind: 'section', title: 'Reliability', subtitle: 'Failure rate and latency of the services picked above' },
      { kind: 'panel', title: 'Failure rate', width: '2/3', source: { trend: { blueprint: 'service', field: 'failure_trend', pick: ['$services'] } }, view: { show: 'line', unit: '%' } },
      { kind: 'panel', title: 'Requests by tier', width: '1/3', source: list(), view: { show: 'donut', x: 'tier', y: 'requests' } },
      { kind: 'panel', title: 'Latency', subtitle: 'The slowest 5% of requests', width: 'full', source: { trend: { blueprint: 'service', field: 'latency_trend', pick: ['$services'] } }, view: { show: 'area', unit: 'ms' } },
      { kind: 'section', title: 'AI gateway' },
      { kind: 'panel', title: 'Requests a day, by caller', width: '2/3', source: { dataset: 'gateway_requests' }, view: { show: 'stacked-bars', x: 'at', y: 'requests', split: 'caller' } },
      { kind: 'panel', title: 'Who calls it most', width: '1/3', source: { dataset: 'gateway_requests' }, view: { show: 'hbars', x: 'caller', y: 'requests' } },
      { kind: 'panel', title: 'Requests this year', subtitle: 'A year back, while the page reads 30 days', width: '2/3', range: '1y', source: { dataset: 'gateway_requests' }, view: { show: 'stacked-bars', x: 'at', y: 'requests', split: 'caller' } },
      { kind: 'panel', title: 'Services by health', subtitle: 'Every service, whatever the range', width: '1/3', source: list(), view: { show: 'donut', x: 'health', total: 'count', values: { on_track: 'On track', look: 'Needs a look', off_track: 'Off track' }, names: { rows: 'services' } } },
      { kind: 'section', title: 'Catalog' },
      { kind: 'panel', title: 'Every service', width: 'full', source: list({ fields: ['team', 'tier', 'health', 'requests', 'errors', 'p95', 'latency_trend'] }), view: { show: 'grid' } },
    ],
  });
}
