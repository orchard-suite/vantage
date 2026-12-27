/**
 * Runs every surface at each level of people (VAN-0012). Level 1 is one
 * person, the busiest, loading each surface in turn. A larger level is
 * that many of the busiest people working at once, each at a heavy
 * person's busiest-hour pace with the load model's mix, each with an agent
 * beside them at its own pace, and the organization's own pollers; a
 * prober walks every surface in turn the whole time, so each surface is
 * timed under that load however rare it is in the mix.
 *
 * Each load is timed whole: its steps in order, a step's requests at once.
 * After each level the hub's own ledger (VAN-3107) says where each route's
 * time went: the database, files, calls out, or its own code, and how many
 * statements one request sent. At the end the hub's own timings of the
 * same routes stand beside the bench's: on a hub nobody else uses, the
 * two measure the same loads, from outside and from inside.
 */
import type { BenchHub } from '../hub-process.ts';
import { connectPostgres } from '../../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../../packages/hub/src/log.ts';
import type { Manifest } from './manifest.ts';
import { MODEL_FILE, type Model } from './model.ts';
import { asked, SURFACES, type Ask, type Subject, type Surface } from './surfaces.ts';
import { RUN_HEADER } from '../../../packages/mcp/src/run-header.ts';
import { budgetOf, BAR, type Budget } from './budgets.ts';
import { BUDGETS, EVEN } from '../../../packages/hub/src/web/surface-budgets.ts';
import { readFileSync } from 'node:fs';
import type { RequestTrace } from '../../../packages/hub/src/load/load.ts';
import { openChats, READ_MS, type ChatDoor, type Chats } from './chat.ts';

export interface RunOptions {
  readonly levels: readonly number[];
  readonly seconds: number;
  readonly only?: readonly string[] | undefined;
  /** Keep the busiest statements of each surface at level 1, from pg_stat_statements. */
  readonly statements: boolean;
  /** Bulk redraws a minute beside the people, at each level past 1. */
  readonly redrawsPerMinute: number;
  /** Times the hub's jobs and loops from the first level of people at once to the run's end, beside the busiest hub's. */
  readonly background?: boolean;
  readonly log: (line: string) => void;
}

export interface Timing {
  readonly surface: string;
  readonly level: number;
  readonly n: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly errors: number;
  readonly error?: string;
  readonly budget: Budget;
}

/** Where one route's time went at one level, per request, from the hub's ledger. */
export interface Split {
  readonly route: string;
  readonly level: number;
  readonly calls: number;
  readonly ms: number;
  readonly db: number;
  /** Time spent waiting for a database connection to come free. */
  readonly pool: number;
  readonly files: number;
  readonly outbound: number;
  readonly own: number;
  readonly statements: number;
  readonly rows: number;
  readonly trips: number;
  /** The database's own time, from its own counters; null where it keeps none. */
  readonly dbOwn: number | null;
}

export interface Statement {
  readonly surface: string;
  readonly query: string;
  readonly calls: number;
  /** Calls for each load of the surface. */
  readonly perLoad: number;
  readonly meanMs: number;
  readonly totalMs: number;
  readonly rows: number;
}

/** A route's timings as the hub's own ledger kept them over the run's window. */
export interface HubTiming {
  readonly surface: string;
  readonly route: string;
  readonly calls: number;
  readonly p50: number | null;
  readonly p95: number | null;
  readonly p99: number | null;
}

export interface RunResult {
  readonly at: string;
  readonly manifest: Pick<Manifest, 'scale' | 'counts' | 'built'>;
  readonly model: Model;
  readonly timings: readonly Timing[];
  readonly splits: readonly Split[];
  readonly statements: readonly Statement[];
  /** The hub's own timings of the surfaces' routes, beside the bench's. */
  readonly hub: readonly HubTiming[];
  /** Each surface and level past the bar or its budget, a line each. */
  readonly over: readonly string[];
  /** What the busiest person's loads acted on, so a browser can open the same pages (scripts/bench/browser.ts). */
  readonly subject: Subject;
  /** One trip with next to no work in it, as this hub measured it, beside the busiest hub's from the model; and whether the database's own time was counted. */
  readonly database: { readonly tripMs: number | null; readonly busiestMs: number | null; readonly counted: boolean };
  /** The hub's jobs and loops over the run, in ms of their time an hour, beside the busiest hub's from the model. */
  readonly background?: { readonly jobsMsPerHour: number; readonly loopsMsPerHour: number; readonly busiest: Model['background'] | null };
}

const pct = (xs: readonly number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]! : NaN;
};
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** A wait with the given mean, as people's pauses are: mostly short, now and then long. */
const pause = (meanMs: number): number => -Math.log(1 - Math.random()) * meanMs;

/** One person's doors: their browser (signed in by the proxy's headers) and their agent (their token). */
export class Client {
  private id = 0;
  /** Each answer's own measurement, kept while set: the hub sends one when it runs with LOAD_TRACE (scripts/bench/perf/trace.ts). */
  traces: { readonly path: string; readonly trace: RequestTrace }[] | undefined;
  constructor(
    readonly subject: Subject,
    private readonly url: string,
    private readonly origin: string,
    private readonly token: string,
    private readonly sessionToken: string,
    /** Their open chat, when the run times one. */
    private readonly chat?: ChatDoor,
  ) {}

  /** Sends one request and reads its whole answer; answers why it failed, or the answer. */
  async send(a: Ask, prior: Readonly<Record<string, unknown>>): Promise<{ error?: string; answer?: Readonly<Record<string, unknown>> }> {
    const made = a.after ? a.after(prior) : a.body;
    const e = a.admin ? this.subject.admin : this.subject.email;
    const headers: Record<string, string> = a.session
      ? { authorization: `Bearer ${this.sessionToken}`, [RUN_HEADER]: `bench-${this.subject.email.replace(/[^a-z0-9]+/gi, '-')}`, 'content-type': 'application/json', accept: 'application/json' }
      : a.tool
      ? { authorization: `Bearer ${this.token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
      : { 'x-forwarded-user': e, 'x-forwarded-email': e, origin: this.origin, ...(a.page ? { 'x-vantage-page': '1', accept: 'application/json' } : a.html ? { accept: 'text/html' } : { accept: 'application/json' }), ...(made !== undefined ? { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() } : a.raw ? { 'content-type': a.raw.type } : {}) };
    const body = a.tool ? JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method: 'tools/call', params: { name: a.tool.name, arguments: a.tool.args } }) : made !== undefined ? JSON.stringify(made) : a.raw?.text;
    try {
      const res = await fetch(`${this.url}${a.path}`, { method: a.method, headers, ...(body ? { body } : {}) });
      const text = await res.text();
      const traced = res.headers.get('x-vantage-trace');
      if (this.traces && traced) this.traces.push({ path: `${a.method} ${a.path.split('?')[0]}`, trace: JSON.parse(decodeURIComponent(traced)) as RequestTrace });
      if (res.status >= 400) return { error: `${res.status} ${a.method} ${a.path.split('?')[0]}: ${text.slice(0, 120)}` };
      if (a.tool && (/"isError":\s*true/.test(text) || /"error":\s*\{/.test(text))) return { error: `${a.tool.name} failed: ${text.slice(0, 160)}` };
      return { answer: answerOf(text) };
    } catch (err) {
      return { error: `${a.method} ${a.path.split('?')[0]}: ${(err as Error).message.slice(0, 120)}` };
    }
  }

  /** One whole load of a surface: answers its time and why it failed, if it did. */
  async load(s: Surface): Promise<{ ms: number; error?: string }> {
    if (s.chat) return this.chat ? this.chat.send() : { ms: 0, error: 'no chat open for this person' };
    const t0 = performance.now();
    let error: string | undefined;
    let prior: Readonly<Record<string, unknown>> = {};
    for (const step of s.steps(this.subject)) {
      const sent = await Promise.all(step.map((a) => this.send(a, prior)));
      error ??= sent.find((x) => x.error)?.error;
      if (error) break;
      prior = sent[0]?.answer ?? {};
    }
    return { ms: performance.now() - t0, ...(error ? { error } : {}) };
  }
}

/** An answer read as an object, when it is one. */
function answerOf(text: string): Readonly<Record<string, unknown>> {
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Calls the hub's API as a person, for setup. */
async function as<T>(hub: string, email: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${hub}/api/v1${path}`, { method, headers: { 'x-forwarded-user': email, 'x-forwarded-email': email, origin: hub, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${email} ${method} ${path}: ${res.status} ${text.slice(0, 200)}`);
  return JSON.parse(text) as T;
}

/** Finds what each person's loads act on: their own item and its space, a roadmap item, a document, and a record. */
export async function subjects(hub: BenchHub, m: Manifest, people: readonly string[]): Promise<{ subject: Subject; token: string; sessionToken: string }[]> {
  const day = new Date().toLocaleDateString('en-CA');
  const lead = m.lead;
  const roadmaps = new Map<string, string>();
  for (const k of m.kinds.filter((x) => x.roadmap)) {
    const got = await as<{ rows: { key: string; workspace: string }[] }>(hub.url, lead, 'GET', `/items?kind=${k.prefix}&limit=20&fields=key,workspace`);
    for (const r of got.rows) if (!roadmaps.has(r.workspace)) roadmaps.set(r.workspace, `${r.workspace}/work/${r.key}`);
  }
  const anyRoadmap = [...roadmaps.values()][0] ?? '';
  // A program the hub lists: the fill's own, or the hub's first when it reads its programs elsewhere.
  const listed = (await as<{ scopes: { id: string; kind: string }[] }>(hub.url, lead, 'GET', '/scopes')).scopes.filter((x) => x.kind === 'program').map((x) => x.id);
  const program = m.programs.find((x) => listed.includes(x)) ?? listed[0] ?? '';
  const spaces = new Map<string, { document: string; record: string; registry: string }>();
  const space = async (ws: string): Promise<{ document: string; record: string; registry: string }> => {
    const kept = spaces.get(ws);
    if (kept) return kept;
    const docs = await as<{ documents: { slug: string }[] }>(hub.url, lead, 'GET', `/workspaces/${ws}/documents`);
    const registry = m.registries[m.workspaces.indexOf(ws)] ?? '';
    const refs = (await as<{ decisions: { ref: string }[] }>(hub.url, lead, 'GET', `/registries/${registry}/decisions`).catch(() => ({ decisions: [] }))).decisions;
    const got = { document: docs.documents.find((d) => d.slug.startsWith('service-'))?.slug ?? '', record: refs[0]?.ref ?? '', registry };
    spaces.set(ws, got);
    return got;
  };
  // Many spaces hold no records or service documents at production's shape; a person in one reads another space's.
  const fallback = new Map<'document' | 'record', { workspace: string; ref: string }>();
  const content = async (part: 'document' | 'record', ws: string): Promise<{ workspace: string; ref: string }> => {
    const mine = (await space(ws))[part];
    if (mine) return { workspace: ws, ref: mine };
    if (!fallback.has(part)) {
      for (const w of m.workspaces) {
        const ref = (await space(w))[part];
        if (ref) {
          fallback.set(part, { workspace: w, ref });
          break;
        }
      }
    }
    return fallback.get(part) ?? { workspace: ws, ref: '' };
  };
  const changesAfter = Math.max(0, (await headOf(hub.url, lead)) - CHANGES_BEHIND);
  const out: { subject: Subject; token: string; sessionToken: string }[] = [];
  for (const email of people) {
    const own = await as<{ rows: { key: string; workspace: string; title: string }[] }>(hub.url, email, 'GET', '/items?owner=me&open=true&limit=5&fields=key,workspace,title');
    const held = own.rows.length ? own : await as<{ rows: { key: string; workspace: string; title: string }[] }>(hub.url, email, 'GET', `/items?kind=${m.kinds.find((k) => !k.roadmap)!.prefix}&limit=5&fields=key,workspace,title`);
    const it = held.rows[0]!;
    const other = held.rows[1]?.key ?? (await as<{ rows: { key: string }[] }>(hub.url, email, 'GET', `/items?kind=${it.key.split('-')[0]}&limit=2&fields=key`)).rows.find((r) => r.key !== it.key)?.key ?? it.key;
    const { card } = await as<{ card: { kind: string } }>(hub.url, email, 'GET', `/items/${it.key}?fields=kind`);
    const s = await space(it.workspace);
    const doc = await content('document', it.workspace);
    const rec = await content('record', it.workspace);
    const word = it.title.split(/\W+/).find((w) => w.length >= 5) ?? 'service';
    // A space that keeps no journal opens on its Overview, so the journal is read in the person's own space, which always keeps one.
    const journal = (await as<{ slug: string }>(hub.url, email, 'GET', '/workspaces/~').catch(() => ({ slug: it.workspace }))).slug;
    const { token } = await as<{ token: string }>(hub.url, email, 'POST', '/tokens', { name: 'perf bench agent', kind: 'personal' });
    // A session's hooks speak as its agent, which a personal token is not.
    const session = await as<{ token: string }>(hub.url, email, 'POST', '/tokens', { name: 'perf bench session', kind: 'automation', workspace: '*', role: 'author', agent: 'perf bench session' });
    out.push({ sessionToken: session.token, subject: { email, admin: m.lead, workspace: it.workspace, item: it.key, roadmap: roadmaps.get(it.workspace) ?? anyRoadmap, document: doc.ref, documentSpace: doc.workspace, record: rec.ref, recordSpace: rec.workspace, registry: s.registry, program, word, day, journal, changesAfter, other, move: await thereAndBack(hub.url, email, it.key), kind: card.kind }, token });
  }
  // Each person has opened Today before, as one who uses it daily has, so their first look of the day reads the hub's copy of it (VAN-3157).
  // A few at a time: every person's first read at once fills the hub's database share, and it turns the rest away.
  const first = [...new Set(people)];
  await Promise.all(Array.from({ length: WARM_AT_ONCE }, async () => {
    for (let email = first.shift(); email !== undefined; email = first.shift()) await as(hub.url, email, 'GET', `/day?sources=all&day=${day}`);
  }));
  return out;
}

/**
 * A move open on the item with nothing more asked, made once and taken
 * back, so the bench's move surface can go there and back for the whole
 * run. None when no such pair is open, and then the item may stay where
 * the first move took it: the hub is the bench's own copy.
 */
async function thereAndBack(hub: string, email: string, item: string): Promise<Subject['move']> {
  type Moves = { state: string; moves: { to: string; needs: string[]; approval: boolean }[] };
  const at = await as<Moves>(hub, email, 'GET', `/items/${item}/moves`);
  for (const m of at.moves.filter((x) => !x.needs.length && !x.approval)) {
    const moved = await as(hub, email, 'POST', `/items/${item}/move`, { to: m.to }).then(() => true, () => false);
    if (!moved) continue;
    const back = (await as<Moves>(hub, email, 'GET', `/items/${item}/moves`)).moves.find((x) => x.to === at.state && !x.needs.length && !x.approval);
    if (back && (await as(hub, email, 'POST', `/items/${item}/move`, { to: at.state }).then(() => true, () => false))) return { to: m.to, back: at.state };
    return null;
  }
  return null;
}

/** How many people open Today at once before a run. */
const WARM_AT_ONCE = 8;

/** How far behind the head of the changes a poller reads from: a few minutes of a busy hub's events. */
const CHANGES_BEHIND = 500;

/** The newest position of the hub's changes, found by halving as the lead, who sees every item. */
async function headOf(hub: string, lead: string): Promise<number> {
  const has = async (after: number): Promise<boolean> => (await as<{ changes: unknown[] }>(hub, lead, 'GET', `/changes?after=${after}&limit=1`)).changes.length > 0;
  let hi = 1;
  while (await has(hi)) hi *= 2;
  let lo = Math.floor(hi / 2);
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (await has(mid)) lo = mid;
    else hi = mid;
  }
  return hi;
}

interface LedgerView {
  view: { routes: { name: string; calls: number; p50: number | null; p95: number | null; p99: number | null }[]; tools: { name: string; calls: number; p50: number | null; p95: number | null; p99: number | null }[]; split: { work: string; count: number; ms: number; parts: Record<string, number>; statements: number; rows: number; trips: number; tripPieces: number; dbOwn: number | null }[]; hourly?: ({ hour: string } & Record<string, number>)[]; database?: { counted: boolean; tripMs: number | null } };
}

/** The hub's ledger, per route, summed: read before and after a level, the difference is that level's. */
/** How often the bench hub's processes store their ledgers (LOAD_STORE_MS), so a level reads its own counts. */
export const STORE_MS = 1000;

/**
 * The bench hub's ledger as it stands now: each process has stored what it
 * noted, and the Health room's kept copy is set aside, so the answer is
 * worked out from the rows and never a copy a minute old.
 */
async function freshLoad(hub: BenchHub, lead: string): Promise<LedgerView> {
  await sleep(STORE_MS * 2);
  const db = connectPostgres(hub.databaseUrl, silentLogger, { max: 1 });
  try {
    await db.exec("update load_copies set built_at = 'epoch'");
  } finally {
    await db.close();
  }
  return as<LedgerView>(hub.url, lead, 'GET', '/admin/load?hours=24');
}

async function ledger(hub: BenchHub, lead: string): Promise<Map<string, { count: number; ms: number; parts: Record<string, number>; statements: number; rows: number; trips: number; tripPieces: number; dbOwn: number | null }>> {
  const v = await freshLoad(hub, lead);
  return new Map(v.view.split.map((s) => [s.work, { count: s.count, ms: s.ms, parts: s.parts, statements: s.statements, rows: s.rows, trips: s.trips ?? 0, tripPieces: s.tripPieces ?? 0, dbOwn: s.dbOwn ?? null }]));
}

/**
 * Each surface's trips, database time, and own time against its budgets
 * (surface-budgets.ts), at the fewest people measured, where nothing waits
 * on anything else. A route is its surface's when the surface names it.
 */
function overBudgets(chosen: readonly Surface[], splits: readonly Split[]): string[] {
  const least = Math.min(...splits.map((x) => x.level));
  const out: string[] = [];
  for (const s of chosen) {
    const b = BUDGETS[s.id] ? BUDGETS[s.id]! : { trips: Infinity, ...EVEN };
    for (const x of splits.filter((y) => y.level === least && asked(s).includes(y.route.startsWith('tool:') ? `tool ${y.route.slice(5)}` : y.route))) {
      if (x.trips > b.trips) out.push(`${s.id} at ${least}: ${x.trips} trips, over ${b.trips}`);
      if (x.dbOwn !== null && x.dbOwn > b.dbMs) out.push(`${s.id} at ${least}: ${x.dbOwn} ms in the database itself, over ${b.dbMs} ms`);
      if (x.own > b.ownMs) out.push(`${s.id} at ${least}: ${x.own} ms of Vantage's own, over ${b.ownMs} ms`);
    }
  }
  return out;
}

function splitsOf(before: Awaited<ReturnType<typeof ledger>>, after: Awaited<ReturnType<typeof ledger>>, level: number): Split[] {
  const out: Split[] = [];
  for (const [work, a] of after) {
    const b = before.get(work);
    const calls = a.count - (b?.count ?? 0);
    if (calls <= 0 || work.startsWith('job:') || work === 'background') continue;
    const per = (x: number, y = 0): number => Math.round(((x - y) / calls) * 10) / 10;
    const part = (k: string): number => per(a.parts[k] ?? 0, b?.parts[k] ?? 0);
    out.push({ route: work, level, calls, ms: per(a.ms, b?.ms), db: part('db'), pool: part('pool'), files: part('files'), outbound: part('outbound'), own: part('own'), statements: per(a.statements, b?.statements), rows: per(a.rows, b?.rows), trips: Math.round(((a.trips - (b?.trips ?? 0)) / Math.max(1, a.tripPieces - (b?.tripPieces ?? 0))) * 10) / 10, dbOwn: a.dbOwn === null ? null : per(a.dbOwn, b?.dbOwn ?? 0) });
  }
  return out.sort((x, y) => y.ms - x.ms);
}

export async function runBench(hub: BenchHub, server: string, m: Manifest, o: RunOptions): Promise<RunResult> {
  const model = JSON.parse(readFileSync(MODEL_FILE, 'utf8')) as Model;
  const chosen = SURFACES.filter((s) => !o.only || o.only.includes(s.id));
  const most = Math.max(...o.levels);
  o.log(`run: finding what ${most} people work on`);
  // A hub with fewer made-up people than a level has each of them work in several sessions at once.
  const pool = Array.from({ length: Math.max(most, 20) }, (_, i) => m.people[i % m.people.length]!);
  const people = await subjects(hub, m, pool);
  const chats: Chats | undefined = chosen.some((s) => s.chat) ? await openChats(hub, m.lead, people.map((p) => p.subject.email), o.log) : undefined;
  const clients = people.map((p, i) => new Client(p.subject, hub.urls[i % hub.urls.length]!, hub.url, p.token, p.sessionToken, chats?.doors[i]));
  const samples = new Map<string, { ms: number[]; errors: string[] }>();
  const note = (level: number, s: Surface, r: { ms: number; error?: string }): void => {
    const k = `${level}\t${s.id}`;
    const x = samples.get(k) ?? samples.set(k, { ms: [], errors: [] }).get(k)!;
    x.ms.push(r.ms);
    if (r.error) x.errors.push(r.error);
  };
  const splits: Split[] = [];
  const statements: Statement[] = [];
  // Statements are read from the hub's own database.
  const pg = o.statements ? connectPostgres(server, silentLogger, { max: 1 }) : undefined;
  // Background work is timed from the first level of people at once, past the hub's start-up passes, to the run's end;
  // each area's time is summed over the hours since then, so an old hour leaving the window never moves it.
  let started: { at: number; from: number; areas: Record<string, number> } | undefined;
  const areasAt = async (from: number): Promise<Record<string, number>> => {
    const out: Record<string, number> = {};
    for (const h of (await freshLoad(hub, m.lead)).view.hourly ?? []) if (Date.parse(h.hour) >= from) for (const [k, v] of Object.entries(h)) if (typeof v === 'number') out[k] = (out[k] ?? 0) + v;
    return out;
  };
  try {
    for (const level of o.levels) {
      const before = await ledger(hub, m.lead);
      if (level === 1) {
        // One person at a time, the busiest twenty in turn: each opens the surface fresh, as a person does, and no one's
        // answer held in a process's memory for a few seconds answers the next load.
        const turn = clients.slice(0, 20);
        for (const s of chosen) {
          await clients[0]!.load(s); // warm: the first load starts what a process starts once
          if (pg) await pg.exec('select pg_stat_statements_reset()');
          const runs = s.writes ? 10 : 20;
          for (let i = 0; i < runs; i++) note(level, s, await turn[i % turn.length]!.load(s));
          if (pg) statements.push(...(await busiest(pg, new URL(hub.databaseUrl).pathname.slice(1), s.id, runs)));
          o.log(`level 1: ${s.id} ${Math.round(pct(samples.get(`1\t${s.id}`)!.ms, 95))} ms p95`);
        }
      } else {
        if (o.background && !started) {
          const from = Math.floor(Date.now() / 3_600_000) * 3_600_000;
          started = { at: Date.now(), from, areas: await areasAt(from) };
        }
        await atOnce(clients.slice(0, level), chosen, model, o.seconds, level, o.redrawsPerMinute, note, o.log);
      }
      splits.push(...splitsOf(before, await ledger(hub, m.lead), level));
    }
  } finally {
    await pg?.close();
    await chats?.close();
  }
  let background: RunResult['background'];
  if (started) {
    const s = started;
    const ended = await areasAt(s.from);
    const hours = (Date.now() - s.at) / 3_600_000;
    const per = (k: string): number => Math.round(((ended[k] ?? 0) - (s.areas[k] ?? 0)) / hours);
    background = { jobsMsPerHour: per('jobs'), loopsMsPerHour: per('loops'), busiest: model.background ?? null };
    const b = model.background;
    o.log(`background, over ${Math.round(hours * 60)} min: jobs ${background.jobsMsPerHour} ms and loops ${background.loopsMsPerHour} ms of their time an hour${b ? `; the busiest hub's, jobs ${b.jobsMsPerHour} ms and loops ${b.loopsMsPerHour} ms` : ''}`);
  }
  const hubView = (await freshLoad(hub, m.lead)).view;
  const hubTimings: HubTiming[] = chosen.flatMap((s) =>
    asked(s).flatMap((route) => {
      const r = route.startsWith('tool ') ? hubView.tools.find((t) => t.name === route.slice(5)) : hubView.routes.find((t) => t.name === route);
      return r ? [{ surface: s.id, route, calls: r.calls, p50: r.p50, p95: r.p95, p99: r.p99 }] : [];
    }),
  );
  const timings: Timing[] = [...samples].map(([k, x]) => {
    const [level, id] = k.split('\t') as [string, string];
    const errs = x.errors;
    return { surface: id, level: Number(level), n: x.ms.length, p50: Math.round(pct(x.ms, 50)), p95: Math.round(pct(x.ms, 95)), p99: Math.round(pct(x.ms, 99)), max: Math.round(Math.max(...x.ms)), errors: errs.length, ...(errs[0] ? { error: errs[0] } : {}), budget: budgetOf(id) };
  });
  const over = timings.flatMap((t) => [
    ...(t.p99 > t.budget.p99 ? [`${t.surface} at ${t.level}: p99 ${t.p99} ms, over ${t.budget.p99} ms`] : []),
    ...(t.errors ? [`${t.surface} at ${t.level}: ${t.errors} of ${t.n} failed: ${t.error}`] : []),
  ]);
  over.push(...overBudgets(chosen, splits));
  printTable(timings, o.levels);
  printHub(hubTimings);
  return { at: new Date().toISOString(), manifest: { scale: m.scale, counts: m.counts, built: m.built }, model, timings, splits, statements, hub: hubTimings, over, subject: people[0]!.subject, database: { tripMs: hubView.database?.tripMs ?? null, busiestMs: model.database?.tripMs ?? null, counted: hubView.database?.counted ?? false }, ...(background ? { background } : {}) };
}

/** `level` people at once with their agents, the organization's pollers, and a prober over every surface. */
async function atOnce(clients: readonly Client[], all: readonly Surface[], model: Model, seconds: number, level: number, redrawsPerMinute: number, note: (level: number, s: Surface, r: { ms: number; error?: string }) => void, log: (line: string) => void): Promise<void> {
  const until = Date.now() + seconds * 1000;
  const chosen = all.filter((s) => !s.paced && !s.chat);
  const pick = (who: 'person' | 'agent'): Surface => {
    const pool = chosen.filter((s) => s.who === who);
    const total = pool.reduce((n, s) => n + (model.mix[s.id] ?? 0), 0);
    let r = Math.random() * total;
    for (const s of pool) if ((r -= model.mix[s.id] ?? 0) <= 0) return s;
    const first = pool[0];
    if (!first) throw new Error(`no ${who} surface to load`);
    return first;
  };
  const personGap = 3_600_000 / Math.max(1, model.person.peakPerHour);
  const agentGap = 3_600_000 / Math.max(1, model.agent.peakPerHour);
  const loop = async (c: Client, who: 'person' | 'agent', gap: number): Promise<void> => {
    // People arrive over the first ten seconds, as they do.
    await sleep(Math.random() * 10_000);
    while (Date.now() < until) {
      const s = pick(who);
      note(level, s, await c.load(s));
      await sleep(pause(gap));
    }
  };
  const prober = async (): Promise<void> => {
    await sleep(10_000);
    for (let i = 0; Date.now() < until; i++) {
      const s = chosen[i % chosen.length]!;
      const c = clients[i % clients.length]!;
      note(level, s, await c.load(s));
    }
  };
  const pollers = chosen.some((s) => s.id === 'api-changes') ? Array.from({ length: 3 }, async (_, i) => {
    const s = chosen.find((x) => x.id === 'api-changes')!;
    while (Date.now() < until) {
      note(level, s, await clients[i % clients.length]!.load(s));
      await sleep(2000);
    }
  }) : [];
  // Work too heavy for a person's pace (a bulk redraw) runs at its own named rate, on its own clock.
  const paced = all.filter((s) => s.paced).map(async (s, i) => {
    if (redrawsPerMinute <= 0) return;
    await sleep(10_000);
    for (let n = i; Date.now() < until; n++) {
      note(level, s, await clients[n % clients.length]!.load(s));
      await sleep(60_000 / redrawsPerMinute);
    }
  });
  // Every person keeps a chat open and chats at a person's pace: a message, its answer read, the next.
  const chatting = all.filter((s) => s.chat).flatMap((s) => clients.map(async (c) => {
    await sleep(Math.random() * 10_000);
    while (Date.now() < until) {
      note(level, s, await c.load(s));
      await sleep(pause(READ_MS));
    }
  }));
  log(`level ${level}: ${clients.length} people and their agents for ${seconds} s${redrawsPerMinute > 0 ? `, ${redrawsPerMinute} bulk redraws a minute` : ''}`);
  // A run narrowed to one side's surfaces (--only) loads only that side, and only with surfaces the model gives a share: one with none is timed by the prober alone, never loaded at a whole side's pace.
  const sides = (['person', 'agent'] as const).filter((who) => chosen.some((s) => s.who === who && (model.mix[s.id] ?? 0) > 0));
  await Promise.all([...sides.flatMap((who) => clients.map((c) => loop(c, who, who === 'person' ? personGap : agentGap))), ...(chosen.length ? [prober(), prober()] : []), ...pollers, ...paced, ...chatting]);
}

/** The statements one surface's loads sent, busiest first, from pg_stat_statements since it was reset. */
async function busiest(pg: ReturnType<typeof connectPostgres>, database: string, surface: string, loads: number): Promise<Statement[]> {
  const rows = await pg.query<{ query: string; calls: string; mean: number; total: number; rows: string }>(
    `select query, calls::text, mean_exec_time as mean, total_exec_time as total, rows::text from pg_stat_statements
      where dbid = (select oid from pg_database where datname = $1) and query not ilike '%pg_stat_statements%'
      order by total_exec_time desc limit 12`,
    [database],
  );
  return rows.map((r) => ({ surface, query: r.query.replace(/\s+/g, ' ').slice(0, 600), calls: Number(r.calls), perLoad: Math.round((Number(r.calls) / loads) * 10) / 10, meanMs: Math.round(r.mean * 100) / 100, totalMs: Math.round(r.total), rows: Number(r.rows) }));
}

function printTable(timings: readonly Timing[], levels: readonly number[]): void {
  const ids = [...new Set(timings.map((t) => t.surface))];
  const cell = (t: Timing | undefined): string => (t ? `${t.p50}/${t.p95}/${t.p99}${t.errors ? '!' : ''}` : '-').padStart(20);
  console.log(`\n${'surface'.padEnd(16)}${levels.map((l) => `${l} people p50/p95/p99`.padStart(20)).join('')}   bar p99 ${BAR.p99}`);
  for (const id of ids) console.log(`${id.padEnd(16)}${levels.map((l) => cell(timings.find((t) => t.surface === id && t.level === l))).join('')}`);
}

/** The hub's own timings of the same routes, beside the bench's: what the server saw, without the network or the client. */
function printHub(rows: readonly HubTiming[]): void {
  if (!rows.length) return;
  const ms = (x: number | null): string => (x === null ? '-' : String(Math.round(x)));
  console.log(`\n${'surface'.padEnd(16)}${'the hub saw: route'.padEnd(48)}${'calls'.padStart(8)}${'p50/p95/p99'.padStart(20)}`);
  for (const r of rows) console.log(`${r.surface.padEnd(16)}${r.route.padEnd(48)}${String(r.calls).padStart(8)}${`${ms(r.p50)}/${ms(r.p95)}/${ms(r.p99)}`.padStart(20)}`);
}
