/**
 * Each surface's trips to the database (VAN-3123 point 6), at two sizes of
 * data. A page or an agent's call is counted on a hub of 20 items, then
 * again after 180 more: one that sends more at the larger reads row by
 * row, and fails, however few it sent at the smaller. A count over its
 * budget fails, and so does a statement sent twice with the same values.
 * The count is the request's own, as the load ledger counts it, so the
 * statements inside a transaction count too. The build of one person's
 * queue, which a worker does and no request carries, is held the same way.
 *
 * A witness: it seeds a hub and reads every surface at both sizes, six
 * seconds of processor time alone and twice that beside a landing's other
 * files, so a landing runs it only when it changes this file or one it
 * imports, and GitHub's run of every file runs it on every push.
 */
import { expect, test } from 'bun:test';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { settleModels, SAMPLE_YAML, testApp, type TestApp } from '../testing.ts';
import { migratedCopy } from '../scratch.ts';
import { connectPglite } from '../db/pglite.ts';
import { currentWork, type Work } from '../load/work.ts';
import { changeOf } from '../load/loader.ts';
import { BUDGETS, GROWS, READS_SHARED, SURFACES, type Asked, type At } from './surface-budgets.ts';
import { loadingHeld, SETS } from '../shared/held.ts';
import { keepForecast } from '../forecast/plan.ts';
import { createWorker } from '../worker/loop.ts';
import { buildDesks } from '../models/desk.ts';

const KINDS = [
  { space: 'beacon', yaml: 'title: Beacon roadmap\nkind: { prefix: BCN, name: Beacon roadmap, base: work-item }\nviews: []\n' },
  { space: 'beacon', yaml: 'title: Beacon bugs\nkind: { prefix: BUG, name: Beacon bugs, base: work-item }\nviews: []\n' },
  { space: 'harbor', yaml: 'title: Harbor work\nkind: { prefix: HAR, name: Harbor work, base: work-item }\nviews: []\n' },
];
const PREFIXES = ['BCN', 'BUG', 'HAR'];
const RECORD = { category: 1, deciders: ['ada@example.com'], title: 'Beacon keeps one map', context: 'Two maps drift.', decision: 'Beacon keeps one map.', consequences: 'One place to look.', alternatives: [], decidedOn: '2026-12-01' };
const RUN = 'budget-run';
const KEY = 'k'.repeat(43);

/**
 * A seeded hub on Postgres in memory, which answers every statement in the
 * order it was sent. A server answers statements sent side by side in any
 * order, and what each answer leads to then goes in one trip or in two: a
 * count of trips would change with how busy the machine is.
 */
async function hub() {
  const t = await testApp({ db: connectPglite(await migratedCopy()) });
  return { ...t, made: await seed(t) };
}

/** Two spaces, three kinds, 20 items with a parent, a wait, and a note, a map, a record, a journal day, and Ada's agent with its session. */
async function seed(t: TestApp) {
  const ada = await t.bearer('ada', { admin: true });
  const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
  for (const name of ['Beacon', 'Harbor']) await send('POST', '/workspaces', { name });
  for (const k of KINDS) await send('POST', `/workspaces/${k.space}/documents`, { yaml: k.yaml });
  for (let i = 0; i < 20; i++) await send('PUT', '/items', { kind: PREFIXES[i % 3], title: `Item ${i}`, owner: 'ada@example.com' });
  await send('PUT', '/items', { item: 'BCN-2', parent: 'BCN-1' });
  await send('POST', '/items/BCN-2/links', { rel: 'waits-on', target: 'BCN-3' });
  await send('POST', '/items/BCN-2/notes', { text: 'A note on the item.' });
  await send('POST', '/workspaces/beacon/documents', { name: 'Beacon map', yaml: SAMPLE_YAML });
  await send('POST', '/workspaces/beacon/registries', { prefix: 'BEA', name: 'Beacon decisions' });
  await send('POST', '/registries/BEA/decisions', RECORD);
  const day = new Date().toLocaleDateString('en-CA');
  const journal = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string; kind?: string }[]).find((w) => !['beacon', 'harbor'].includes(w.slug))!.slug;
  await send('PUT', `/workspaces/${journal}/journal/${day}`, { text: '## Morning\n\nA line.\n' });
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  const { plaintext } = await createToken(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, kind: 'personal', name: 'claude-code', agentId: agent.id });
  const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'claude-code', version: '2.1.0' } } };
  await t.app.request('/mcp', { method: 'POST', headers: { ...MCP, authorization: `Bearer ${plaintext}`, 'x-vantage-run': RUN, 'x-vantage-run-key': KEY }, body: JSON.stringify(init) });
  return { headers: ada.headers, token: plaintext, journal, day, record: 'BEA-1001', orgId: ada.principal.orgId };
}

const MCP = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };

/** Sends one surface's request as a browser, an agent, or a session's hook would. */
function asker(t: TestApp, made: { headers: Record<string, string>; token: string }): (a: Asked) => Promise<Response> | Response {
  let id = 1;
  return (a) => {
    if (a.tool) return t.app.request('/mcp', { method: 'POST', headers: { ...MCP, authorization: `Bearer ${made.token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name: a.tool.name, arguments: a.tool.args } }) });
    if (a.hook) return t.app.request(a.path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-vantage-run': RUN, authorization: `Bearer vrk_${KEY}` }, body: JSON.stringify(a.body) });
    const who = a.agent ? { authorization: `Bearer ${made.token}` } : made.headers;
    const sends = a.body === undefined ? {} : { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() };
    return t.app.request(a.path, { method: a.method ?? 'GET', headers: { ...who, ...sends, ...(a.page ? { 'x-vantage-page': '1', accept: 'application/json' } : {}) }, ...(a.body === undefined ? {} : { body: JSON.stringify(a.body) }) });
  };
}

interface Count {
  readonly trips: number;
  /** Statements sent again with the same values and no write between, the first of them. */
  readonly twice: readonly string[];
  /** Statements that read only facts every process holds (shared/held.ts), the first of each. */
  readonly shared: readonly string[];
}

/** The tables of the facts a request reads from what its process holds; people are read through them too, but a person's own row is read by key on purpose. */
const HELD = new Set<string>([...SETS.kinds, ...SETS.scopes, ...SETS.spaces, ...SETS.teams, ...SETS.access]);

/** Whether a statement reads only held tables: every table after a from or a join is one. */
const readsOnlyHeld = (text: string): boolean => readsOnly(text, HELD);

function readsOnly(text: string, held: ReadonlySet<string>): boolean {
  const tables = [...text.matchAll(/\b(?:from|join)\s+([a-z_][a-z0-9_]*)\b(?!\s*\()/gi)].map((m) => m[1]!.toLowerCase());
  return tables.length > 0 && tables.every((t) => held.has(t));
}

/** Sends every surface once, as a busy hub has served each before: what each process holds is warm, and what each load writes is there. */
async function warm(ask: (a: Asked) => Promise<Response> | Response, at: At): Promise<void> {
  for (const s of SURFACES) await (await ask(s.ask(at))).text();
}

/** Counts each surface's trips, once each, as the ledger counts the request that carries it. */
async function countAll(t: TestApp, ask: (a: Asked) => Promise<Response> | Response, at: At): Promise<Map<string, Count>> {
  const out = new Map<string, Count>();
  let last: Work | undefined;
  const ended = t.ctx.load.endRequest.bind(t.ctx.load);
  t.ctx.load.endRequest = (work, r) => ((last = work), ended(work, r));
  // The same statement with the same values, seen through the database a request uses. A write starts afresh: what it changed is read again.
  let sent: { work: Work | undefined; key: string; text: string; own: boolean }[] = [];
  let writes = 0;
  const { db, dbRead } = t.ctx;
  // A statement inside a transaction, or one that fills what the process holds, may read a held fact: a write reads what it changes where it changes it.
  const note = (text: string, params: readonly unknown[] | undefined, inTx: boolean): void => {
    if (changeOf(text)) writes++;
    else sent.push({ work: currentWork(), key: `${writes}\n${text.replace(/\s+/g, ' ')} ${JSON.stringify(params ?? [])}`, text: text.replace(/\s+/g, ' '), own: inTx || loadingHeld() });
  };
  const seen = (d: typeof db, inTx = false): typeof db => ({ ...d, query: ((text: string, params?: readonly unknown[]) => (note(text, params, inTx), d.query(text, params))) as typeof d.query, transaction: (fn) => d.transaction((tx) => fn(seen(tx, true))) });
  Object.assign(t.ctx, { db: seen(db), dbRead: seen(dbRead) });
  try {
    for (const s of SURFACES) {
      last = undefined;
      sent = [];
      const r = await ask(s.ask(at));
      const text = await r.text();
      if (r.status >= 400 || /"isError":\s*true/.test(text)) throw new Error(`${s.id} answered ${r.status}: ${text.slice(0, 300)}`);
      if (!last) throw new Error(`${s.id} was not counted as a request`);
      const mine = sent.filter((x) => x.work === last).map((x) => x.key);
      const twice = [...new Set(mine.filter((k, i) => mine.indexOf(k) !== i))].map((k) => k.slice(k.indexOf('\n') + 1, k.indexOf('\n') + 161));
      const shared = [...new Set(sent.filter((x) => x.work === last && !x.own && readsOnlyHeld(x.text)).map((x) => x.text.slice(0, 160)))];
      out.set(s.id, { trips: (last as Work).trips, twice, shared });
    }
  } finally {
    Object.assign(t.ctx, { db, dbRead });
    t.ctx.load.endRequest = ended;
  }
  return out;
}

/** The hub as a busy one keeps it between loads: its documents drawn, its read models folded, and its forecast made. */
async function settled(t: TestApp, orgId: string): Promise<void> {
  await createWorker(t.ctx).drain();
  await settleModels(t.ctx);
  await keepForecast(t.ctx.db, orgId);
}

test('a surface over its budget, sending a statement twice, or sending more as data grows fails', async () => {
  const t = await hub();
  const ask = asker(t, t.made);
  await warm(ask, t.made);
  await settled(t, t.made.orgId);
  const small = await countAll(t, ask, t.made);
  // Ten times the items, and twice the spaces and kinds: a surface that reads one of them at a time sends more.
  for (const name of ['Cedar', 'Delta']) await ask({ path: '/api/v1/workspaces', method: 'POST', body: { name } });
  const more = ['CED', 'CDB', 'DEL', 'DLB'];
  for (const [i, prefix] of more.entries()) await ask({ path: `/api/v1/workspaces/${i < 2 ? 'cedar' : 'delta'}/documents`, method: 'POST', body: { yaml: `title: ${prefix} work\nkind: { prefix: ${prefix}, name: ${prefix} work, base: work-item }\nviews: []\n` } });
  const all = [...PREFIXES, ...more];
  for (let i = 0; i < 180; i++) await ask({ path: '/api/v1/items', method: 'PUT', body: { kind: all[i % all.length], title: `Item ${20 + i}`, owner: 'ada@example.com' } });
  await warm(ask, t.made);
  await settled(t, t.made.orgId);
  const large = await countAll(t, ask, t.made);
  const over: string[] = [];
  for (const s of SURFACES) {
    const a = small.get(s.id)!;
    const b = large.get(s.id)!;
    const budget = BUDGETS[s.id]?.trips;
    if (budget === undefined) over.push(`${s.id}: no budget; it sent ${a.trips} at 20 items`);
    else if (Math.max(a.trips, b.trips) > budget) over.push(`${s.id}: ${Math.max(a.trips, b.trips)} trips, budget ${budget}`);
    else if (Math.max(a.trips, b.trips) < budget) over.push(`${s.id}: ${Math.max(a.trips, b.trips)} trips; lower its budget from ${budget}`);
    for (const st of new Set([...a.twice, ...b.twice])) over.push(`${s.id}: sent twice with the same values: ${st}`);
    const grows = b.trips > a.trips;
    if (grows && !GROWS[s.id]) over.push(`${s.id}: ${a.trips} trips at 20 items, ${b.trips} at 200`);
    if (!grows && GROWS[s.id]) over.push(`${s.id}: no longer grows; take it off the list`);
    const shared = [...new Set([...a.shared, ...b.shared])];
    if (shared.length && !READS_SHARED[s.id]) for (const st of shared) over.push(`${s.id}: reads what every process holds: ${st}`);
    if (!shared.length && READS_SHARED[s.id]) over.push(`${s.id}: reads nothing every process holds; take it off the list`);
  }
  for (const id of [...Object.keys(BUDGETS), ...Object.keys(GROWS), ...Object.keys(READS_SHARED)]) if (!small.has(id)) over.push(`${id}: no such surface`);
  expect(over).toEqual([]);
  // Only a hang reaches this; a busy machine stretches the run past two minutes.
}, 300_000);

test('an agent that reads an item again at the version it holds is told it has not changed, for one small statement', async () => {
  const t = await hub();
  const ask = asker(t, t.made);
  const path = '/api/v1/items/BCN-2';
  const { card } = (await (await ask({ path, agent: true })).json()) as { card: { version: number } };
  let last: Work | undefined;
  const ended = t.ctx.load.endRequest.bind(t.ctx.load);
  t.ctx.load.endRequest = (work, r) => ((last = work), ended(work, r));
  const sent: { work: Work | undefined; text: string }[] = [];
  const { db, dbRead } = t.ctx;
  const seen = (d: typeof db): typeof db => ({ ...d, query: ((text: string, params?: readonly unknown[]) => (sent.push({ work: currentWork(), text }), d.query(text, params))) as typeof d.query, transaction: (fn) => d.transaction((tx) => fn(seen(tx))) });
  Object.assign(t.ctx, { db: seen(db), dbRead: seen(dbRead) });
  try {
    const again = await ask({ path: `${path}?held=${card.version}`, agent: true });
    expect(await again.json()).toEqual({ item: 'BCN-2', unchanged: card.version });
  } finally {
    Object.assign(t.ctx, { db, dbRead });
    t.ctx.load.endRequest = ended;
  }
  // Past its sign-in, which writes when the token was last used, the one statement reads the item by its key.
  const mine = sent.filter((x) => x.work === last && !changeOf(x.text)).map((x) => x.text);
  expect(mine).toHaveLength(1);
  expect(mine[0]).toContain('from item_keys');
});

/** Each statement one build of the queue sends that reads only the facts every process shares, the people among them, and how often; the process holds none of them yet. */
async function buildReads(t: TestApp, userId: string): Promise<Map<string, number>> {
  await t.ctx.db.query('insert into desk_wanted (user_id, org_id) select user_id, org_id from desk_rows where user_id = $1 on conflict do nothing', [userId]);
  t.ctx.load.holding.clear();
  const shared = new Set([...HELD, ...SETS.people]);
  const reads = new Map<string, number>();
  const seen = (d: typeof t.ctx.db): typeof d => ({
    ...d,
    query: ((text: string, params?: readonly unknown[]) => {
      const flat = text.replace(/\s+/g, ' ').trim();
      if (!changeOf(text) && readsOnly(flat, shared)) reads.set(flat, (reads.get(flat) ?? 0) + 1);
      return d.query(text, params);
    }) as typeof d.query,
    transaction: (fn) => d.transaction((tx) => fn(seen(tx))),
  });
  expect(await buildDesks({ ...t.ctx, db: seen(t.ctx.db), dbRead: seen(t.ctx.dbRead) })).toBe(1);
  return reads;
}

test("building one person's queue reads the spaces, the people, and the kinds once each, however many items it holds", async () => {
  const t = await hub();
  const { made } = t;
  const ask = asker(t, made);
  const userId = (await t.ctx.db.query<{ user_id: string }>("select owner_id as user_id from items where key = 'BCN-1'"))[0]!.user_id;
  const send = async (a: Asked): Promise<void> => {
    const r = await ask(a);
    const text = await r.text();
    if (r.status >= 400 || /"isError":\s*true/.test(text)) throw new Error(`${a.path} answered ${r.status}: ${text.slice(0, 300)}`);
  };
  const question = (item: string): Promise<void> => send({ path: '/mcp', tool: { name: 'vantage_item', args: { item, ask: `How long should ${item} keep its prices?`, asks: 'choice', header: `Price life ${item}`, why: 'The cache is built next, and it needs a life.', choices: [{ label: 'A day', line: 'Prices stay fresh.', pick: true, because: 'Prices change each night.' }, { label: 'A week', line: 'The fewest calls.' }] } } });
  const many = (reads: ReadonlyMap<string, number>): string[] => [...reads].filter(([, n]) => n > 1).map(([text, n]) => `${n} times: ${text.slice(0, 140)}`);
  // A first look at the Inbox asks for the row.
  await send({ path: '/inbox', page: true });
  await question('BCN-5');
  await settled(t, made.orgId);
  const small = await buildReads(t, userId);
  expect(small.size).toBeGreaterThan(0);
  expect(many(small)).toEqual([]);
  // More items in more spaces and of more kinds, some with a question.
  for (const [name, prefix] of [['Cedar', 'CED'], ['Delta', 'DEL']] as const) {
    await send({ path: '/api/v1/workspaces', method: 'POST', body: { name } });
    await send({ path: `/api/v1/workspaces/${name.toLowerCase()}/documents`, method: 'POST', body: { yaml: `title: ${name} work\nkind: { prefix: ${prefix}, name: ${name} work, base: work-item }\nviews: []\n` } });
    for (let i = 1; i <= 12; i++) {
      await send({ path: '/api/v1/items', method: 'PUT', body: { kind: prefix, title: `${name} ${i}`, owner: 'ada@example.com' } });
      if (i <= 3) await question(`${prefix}-${i}`);
    }
  }
  await settled(t, made.orgId);
  const large = await buildReads(t, userId);
  expect(many(large)).toEqual([]);
  expect([...large.keys()].filter((k) => !small.has(k))).toEqual([]);
}, 120_000);

/** Each budget in a version of the budgets file. */
function budgetsIn(text: string): Map<string, number> {
  const block = text.slice(text.indexOf('export const BUDGETS'), text.indexOf('};', text.indexOf('export const BUDGETS')));
  return new Map([...block.matchAll(/^\s+'?([\w-]+)'?: (?:at\()?(\d+)\)?,/gm)].map((m) => [m[1]!, Number(m[2])]));
}

test('a budget raised above the one on main fails', async () => {
  // Main's file, by its name now or the one it had before it held three budgets.
  const show = (file: string) => Bun.spawnSync(['git', 'show', `origin/main:packages/hub/src/web/${file}`], { cwd: `${import.meta.dir}/../../../..`, stderr: 'ignore' });
  const first = show('surface-budgets.ts');
  const main = first.exitCode === 0 ? first : show('trip-budgets.ts');
  // A checkout with no main to compare with has nothing to hold its budgets to.
  if (main.exitCode !== 0) return;
  const was = budgetsIn(main.stdout.toString());
  const now = budgetsIn(await Bun.file(`${import.meta.dir}/surface-budgets.ts`).text());
  expect([...now].filter(([id, n]) => n > (was.get(id) ?? Infinity)).map(([id, n]) => `${id}: ${was.get(id)} on main, ${n} here`)).toEqual([]);
});
