/**
 * The preview hub's dashboards (VAN-5058, VAN-5059): Ada's own tabs beside
 * Today (one full, one with a long name, one empty), a dashboard of the
 * Platform space she owns, and one of Sam's Payments space, which reaches
 * her home as a shared tab. Orrery's saved queries and self-service actions
 * are a stand-in on the preview's own network, read for the person as the
 * catalog's `for=` says.
 * Every write goes through the hub's API.
 */

const CATALOG = 'https://catalog.example.com';

const QUERIES = [
  { id: 'q-alerts', title: 'Open alerts by service' },
  { id: 'q-quiet', title: 'Repositories with no commit in ninety days' },
  { id: 'q-owners', title: 'Services by owning team' },
  { id: 'q-cost', title: 'Program cost against budget' },
  { id: 'q-spend', title: 'Cloud spend by day' },
];

const USD = { kind: 'currency', currency: 'USD', minor: true };
/** Each program's cost, each number judged against its budget by Orrery, which names the light of each (ORC-1015). */
const COST = {
  columns: [
    { id: 'title', title: 'Program' },
    { id: 'month', title: 'This month', kind: 'number', format: USD },
    { id: 'month_light', title: 'This month, against budget', kind: 'enum', light: { of: 'month' } },
    { id: 'year', title: 'Year to date', kind: 'number', format: USD },
    { id: 'year_light', title: 'Year to date, against budget', kind: 'enum', light: { of: 'year' } },
    { id: 'last_year', title: 'Last year', kind: 'number', format: USD },
  ],
  rows: [
    ['Beacon', 1_842_000, 'look', 19_310_000, 'on_track', 17_960_000],
    ['Comet', 612_500, 'on_track', 6_480_000, 'on_track', 5_120_000],
    ['Payments', 2_960_000, 'off_track', 27_400_000, 'off_track', 21_800_000],
  ],
};

/** Ninety days of cloud spend, each day held to its own budget, which Orrery names (ORC-1015). */
const SPEND = (() => {
  const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  const days = Array.from({ length: 90 }, (_, i) => 89 - i);
  return {
    columns: [
      { id: 'day', title: 'Day', kind: 'datetime' },
      { id: 'spend', title: 'Spend', kind: 'number', format: USD, budget: { max: { column: 'budget' } } },
      { id: 'budget', title: 'Budget', kind: 'number', format: USD },
    ],
    // Spend climbs through the quarter and passes its budget in the last two weeks; the budget steps up each month.
    rows: days.map((ago, i) => [new Date(today - ago * 86_400_000).toISOString(), Math.round((1_500 + i * 9 + 140 * Math.sin(i / 2.3)) * 100), (ago >= 60 ? 1_600 : ago >= 30 ? 1_900 : 2_100) * 100]),
  };
})();

const ALERTS = {
  columns: [
    { id: 'title', title: 'Service' },
    { id: 'severity', title: 'Severity' },
    { id: 'owner', title: 'Owner' },
    { id: 'opened', title: 'Opened' },
  ],
  rows: [
    ['checkout-api', 'high', 'Payments', '2 hours ago'],
    ['label-printer-bridge', 'medium', 'Platform', 'yesterday'],
    ['beacon-hub', 'low', 'Platform', '3 days ago'],
    ['receipts-worker', 'medium', 'Payments', '4 days ago'],
    ['store-sync', 'low', 'Platform', 'last week'],
    ['refund-settler', 'high', 'Payments', '20 minutes ago'],
    ['comet-builder', 'low', 'Platform', 'last week'],
    ['price-cache', 'medium', 'Platform', '5 days ago'],
    ['inventory-feed', 'low', 'Platform', '2 weeks ago'],
  ],
};

const QUIET = {
  columns: [
    { id: 'title', title: 'Repository' },
    { id: 'last', title: 'Last commit' },
    { id: 'owner', title: 'Owner' },
  ],
  rows: [
    ['shop-legacy-admin', '14 months ago', 'Platform'],
    ['receipt-templates', '6 months ago', 'Payments'],
    ['store-floor-maps', '4 months ago', 'Platform'],
  ],
};

const OWNERS = {
  columns: [
    { id: 'title', title: 'Service' },
    { id: 'team', title: 'Team' },
  ],
  rows: [],
  groups: [
    { column: 'team', value: 'Platform', count: 14 },
    { column: 'team', value: 'Payments', count: 9 },
    { column: 'team', value: 'Stores', count: 4 },
  ],
};

const ANSWERS: Record<string, { columns: unknown[]; rows: unknown[][]; groups?: unknown[] }> = { 'q-alerts': ALERTS, 'q-quiet': QUIET, 'q-owners': OWNERS, 'q-cost': COST, 'q-spend': SPEND };

const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();

/** The self-service actions Ada may run, as Orrery lists them for her, each with its form. */
const ACTIONS = [
  { id: 'restart-workload', title: 'Restart a workload', description: 'Rolls every pod of a workload, one at a time, and waits for each to answer.', group: 'Platform', blueprint: 'workload', lastRun: { id: 'run-41', state: 'succeeded', at: ago(130) }, inputs: { reason: { type: 'text', title: 'Why', required: true } } },
  { id: 'rotate-secret', title: 'Rotate a secret', description: 'Makes a new value, hands it to every workload that reads it, and retires the old one.', group: 'Platform', approval: true, confirm: true, lastRun: { id: 'run-38', state: 'failed', at: ago(60 * 26) }, inputs: { secret: { type: 'enum', title: 'Secret', values: ['checkout-signing-key', 'label-printer-token'], required: true }, notify: { type: 'boolean', title: 'Tell its owners', default: true } } },
  { id: 'request-access', title: 'Ask for repository access', description: 'Asks the repository owners to let you in.', group: 'Access', lastRun: { id: 'run-35', state: 'pending', at: ago(60 * 5) }, inputs: { repository: { type: 'entity', title: 'Repository', blueprint: 'repository', required: true } } },
  { id: 'refresh-catalog', title: 'Refresh the store catalog', description: 'Reads every store again now, past the nightly read.', group: 'Stores', inputs: {} },
  { id: 'clear-price-cache', title: 'Clear the price cache', group: 'Stores', lastRun: { id: 'run-29', state: 'succeeded', at: ago(60 * 50) }, inputs: {} },
  { id: 'start-project', title: 'Start a project space', description: 'Makes a repository, its pipeline, and its catalog entry from the house template.', home: { id: 'program:beacon', title: 'Beacon' }, inputs: { name: { type: 'string', title: 'Name', required: true }, kind: { type: 'enum', title: 'Kind', values: ['service', 'site', 'job'], default: 'service' } } },
  { id: 'pause-label-sync', title: 'Pause the label printer sync', group: 'Stores', inputs: {} },
];
const WORKLOADS = ['checkout-api', 'beacon-hub', 'store-sync', 'label-printer-bridge'].map((key) => ({ blueprint: 'workload', key, title: key }));
let runs = 50;

function actionAnswer(url: URL, init: RequestInit | undefined): Response | undefined {
  if (url.pathname === '/v1/actions') return Response.json({ actions: ACTIONS.map(({ inputs: _i, blueprint: _b, approval: _a, confirm: _c, ...a }) => a) });
  const m = /^\/v1\/actions\/([^/]+)(\/targets|\/run)?$/.exec(url.pathname);
  const a = m && ACTIONS.find((x) => x.id === decodeURIComponent(m[1]!));
  if (!m) return undefined;
  if (!a) return Response.json({ error: 'Unknown action' }, { status: 404 });
  if (m[2] === '/targets') return Response.json({ entities: a.blueprint ? WORKLOADS : [], approval: [], total: a.blueprint ? WORKLOADS.length : 0 });
  if (m[2] === '/run') {
    if (init?.method !== 'POST') return Response.json({ error: 'not found' }, { status: 404 });
    const id = `run-${runs++}`;
    const on = (JSON.parse(String(init.body ?? '{}')) as { entity?: { key: string } }).entity?.key;
    return Response.json(a.approval ? { id, state: 'pending', summary: 'Sent to its owners to approve.' } : { id, state: 'succeeded', summary: on ? `Finished on ${on} in 2 minutes.` : 'Finished in 2 minutes.' }, { status: 201 });
  }
  return Response.json({ ...a, canRun: true });
}

/** The monthly cloud cost report Ada may read, its editions newest first, each with the headline numbers it kept. */
const COST_REPORT = (() => {
  const now = new Date();
  const month = (back: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
  const said = ['Spend passed its budget in the last two weeks; storage grew fastest.', 'Spend held under budget; two idle clusters were retired.', 'The new region doubled egress for a week, then settled.', 'A quiet month, under budget everywhere.'];
  const spend = [6_420_000, 5_310_000, 5_870_000, 4_990_000];
  const budget = [6_000_000, 5_500_000, 5_500_000, 5_000_000];
  const services = [48, 46, 46, 41];
  return {
    report: { key: 'cloud-cost', title: 'Monthly cloud cost' },
    editions: said.map((summary, i) => ({
      number: 24 - i,
      publishedAt: new Date(month(i).getTime() + 2 * 86_400_000 + 15 * 3_600_000).toISOString(),
      summary,
      period: month(i + 1).toISOString().slice(0, 7),
      headline: { spend: spend[i]!, budget: budget[i]!, services: services[i]!, share: Math.round((spend[i]! / budget[i]!) * 1000) / 10 },
    })),
    stats: [
      { name: 'spend', title: 'Spend', format: USD },
      { name: 'budget', title: 'Budget', format: USD },
      { name: 'share', title: 'Of budget', unit: '%', decimals: 1 },
      { name: 'services', title: 'Services billed' },
    ],
  };
})();

function reportAnswer(url: URL): Response | undefined {
  if (url.pathname === '/v1/reports') return Response.json({ reports: [{ key: COST_REPORT.report.key, title: COST_REPORT.report.title, home: { title: 'Platform' } }], total: 1 });
  const m = /^\/v1\/reports\/([^/]+)$/.exec(url.pathname);
  if (!m) return undefined;
  return decodeURIComponent(m[1]!) === COST_REPORT.report.key ? Response.json(COST_REPORT) : Response.json({ error: 'not found' }, { status: 404 });
}

/** A stand-in for the catalog's saved queries, reports, and self-service actions; anything else goes to the next stand-in. */
export function dashboardsEndpoint(next: typeof fetch): typeof fetch {
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
      if (url.origin !== CATALOG) return next(input, init);
      if (url.pathname === '/v1/queries') return Response.json({ queries: QUERIES });
      const acted = actionAnswer(url, init) ?? reportAnswer(url);
      if (acted) return acted;
      const run = /^\/v1\/queries\/([^/]+)\/run$/.exec(url.pathname);
      if (!run) return next(input, init);
      const a = ANSWERS[decodeURIComponent(run[1]!)];
      if (!a) return Response.json({ error: 'no such query' }, { status: 404 });
      const limit = Number(url.searchParams.get('limit') ?? 8);
      return Response.json({ columns: a.columns, rows: a.rows.slice(0, limit).map((values, i) => ({ key: `r${i}`, values })), kept: a.rows.length, ...(a.groups ? { groups: a.groups } : {}) });
    },
    { preconnect: () => undefined },
  );
}

export async function seedDashboards<H>(call: (headers: H, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>, people: { readonly ada: { readonly headers: H }; readonly sam: { readonly headers: H } }, spaces: { platform: string; payments: string }): Promise<void> {
  const { ada, sam } = people;
  // An item with a Done when, partly met, so the item widget has lines to show at its medium size.
  const launch = (await call(ada.headers, 'PUT', '/items', { kind: 'BCN', title: 'The store floor opens on Beacon', owner: 'me', body: 'The ten stores move to the new floor in one week.\n\n## Done when\n\n- Every store has a label printer.\n- The floor map loads in under a second.\n- Store managers sign off on the walk-through.\n' })) as { key: string };
  await call(ada.headers, 'POST', `/items/${launch.key}/ticks`, { criterion: 1, note: 'All ten printers are on the floor.' });
  // A person marked it for a showcase, for the people who run the stores.
  await call(ada.headers, 'POST', `/items/${launch.key}/showcase`, { ask: 'store managers' });
  const maps = (await call(ada.headers, 'PUT', '/items', { kind: 'BCN', title: 'Floor maps load in under a second', owner: 'me' })) as { key: string };
  await call(ada.headers, 'POST', '/dashboards', {
    name: 'Launch week',
    widgets: [
      { kind: 'orrery', size: 's', ref: 'q-cost' },
      { kind: 'orrery', size: 'm', ref: 'q-cost' },
      { kind: 'orrery', size: 'l', ref: 'q-spend' },
      { kind: 'analytics', size: 's', ref: 'shipped@~' },
      { kind: 'analytics', size: 's', ref: 'runs@~?mine' },
      { kind: 'report', size: 's', ref: 'cloud-cost' },
      { kind: 'report', size: 'm', ref: 'cloud-cost' },
      { kind: 'report', size: 'l', ref: 'cloud-cost' },
      { kind: 'item', size: 'm', ref: launch.key },
      { kind: 'program', size: 'm', ref: 'beacon' },
      { kind: 'orrery', size: 'l', ref: 'q-alerts' },
      { kind: 'goals', size: 's' },
      { kind: 'agents', size: 's' },
      { kind: 'program', size: 's', ref: 'comet' },
      { kind: 'item', size: 's', ref: maps.key },
      { kind: 'orrery', size: 'm', ref: 'q-owners' },
      { kind: 'shipped', size: 'm' },
      { kind: 'action', size: 's', ref: 'rotate-secret' },
      { kind: 'actions', size: 'm' },
    ],
  });
  await call(ada.headers, 'POST', '/dashboards', { name: 'Store floor rollout across all ten stores, week by week', widgets: [{ kind: 'orrery', size: 'm', ref: 'q-quiet' }, { kind: 'programs', size: 'm' }] });
  await call(ada.headers, 'POST', '/dashboards', { name: 'Scratch' });
  await call(ada.headers, 'POST', '/dashboards', { name: 'Platform ops', workspace: spaces.platform, widgets: [{ kind: 'program', size: 'm', ref: 'beacon' }, { kind: 'program', size: 'm', ref: 'comet' }, { kind: 'orrery', size: 'm', ref: 'q-quiet' }, { kind: 'actions', size: 'l' }, { kind: 'action', size: 'm', ref: 'restart-workload' }] });
  await call(sam.headers, 'POST', '/dashboards', { name: 'Payments desk', workspace: spaces.payments, widgets: [{ kind: 'orrery', size: 'l', ref: 'q-alerts' }, { kind: 'upkeep', size: 'm' }] });
}
