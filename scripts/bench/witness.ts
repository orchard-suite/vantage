#!/usr/bin/env bun
/**
 * The witness (VAN-0012, VAN-0020): how fast each surface is for the people
 * who use the busiest hub, read from its own load ledger (VAN-3107). Each
 * surface's p50, p95, and p99 stand against the bar, and one request's
 * trips, the database's own time, and Vantage's own time against its
 * budgets (surface-budgets.ts), beside its statements and what they waited
 * for a free connection. Beside them stands how much of the wait is the
 * wire and how much is left to tune (perf/floor.ts), and the surfaces are
 * ranked by what is left times how often they are asked, so the first is
 * where a fix gives people the most back. Nothing is copied and nothing is loaded: it reads
 * what real people's requests cost, as numbers. It ends with the hub's time
 * by kind of work, the jobs and loops people share the database with.
 *
 *   VANTAGE_SOURCE_TOKEN=<admin token> bun scripts/bench/witness.ts --hub https://hub.example.com [--hours 168] [--json out.json]
 *   bun scripts/bench/witness.ts --ledger ledger.json
 *
 * `--bench trace.json` (the speed bench's `--trace --json`) puts each
 * surface's costliest request there beside this hub's, the furthest apart
 * first: a surface far slower on the bench than here is the bench's
 * made-up data to fix, not the hub's code.
 *
 * A percentile is the upper edge of the ledger's bucket it falls in (5, 10,
 * 25, 50, 100, 250, 500 ms, 1 s, and finer past it), so it is a ceiling and
 * moves in steps; the mean is exact, so compare two reads by it.
 *
 * The ledger times each request alone, so a surface that sends several is
 * held by its slowest; a page's whole time is the speed bench's browser
 * run (`speed.ts --browser`). The hub's load is what its people made in
 * the window, not 200 at once: the bar at 200 is the speed bench's. Its
 * last line is the worst p99 of any surface used in the window, and how
 * many surfaces are past the bar or a budget.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { BUDGETS, EVEN } from '../../packages/hub/src/web/surface-budgets.ts';
import { budgetOf } from './perf/budgets.ts';
import { capacityOf, capacityWords, roomOf, roomWords, type Room } from './perf/floor.ts';
import { answered, MODEL_FILE, type Model } from './perf/model.ts';
import { asked, SURFACES } from './perf/surfaces.ts';
import type { SurfaceTrace } from './perf/trace.ts';

interface Timed {
  readonly name: string;
  readonly calls: number;
  /** Calls the hub refused (4xx), a page's health probes among them. */
  readonly extra?: number;
  /** All its calls' time in the hub, added up. */
  readonly ms: number;
  readonly p50: number | null;
  readonly p95: number | null;
  readonly p99: number | null;
}

interface Ledger {
  readonly view: {
    readonly hours: number;
    readonly routes: readonly Timed[];
    readonly tools: readonly Timed[];
    readonly split: readonly { readonly work: string; readonly count: number; readonly parts: Readonly<Record<string, number>>; readonly statements: number; readonly trips: number; readonly tripPieces?: number; readonly dbOwn: number | null }[];
    /** The hub's time on each kind of work in the window, in ms: what its people and agents share the database with. */
    readonly areas?: Readonly<Record<string, number>>;
  };
}

export interface Witnessed {
  readonly surface: string;
  readonly calls: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  /** What one request took in the hub on average, the slowest of the surface's routes. */
  readonly mean: number;
  /** Where a caller on the wire waits; absent when the model holds no wire. */
  readonly room?: Room;
  /** One request's costs, the costliest of the surface's routes; null where the ledger split none of its requests, or counted none of its trips. */
  readonly trips: number | null;
  readonly statements: number | null;
  /** What its statements waited for a free database connection, all of them added up. */
  readonly poolMs: number | null;
  readonly dbOwn: number | null;
  readonly own: number | null;
  readonly over: readonly string[];
}

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
const round = (n: number): number => Math.round(n * 10) / 10;

/** Each surface people or agents used in the ledger's window, against the bar and its budgets. */
export function witness(l: Ledger, model?: Model): Witnessed[] {
  const timed = new Map([...l.view.routes.map((r) => [r.name, r] as const), ...l.view.tools.map((t) => [`tool ${t.name}`, t] as const)]);
  const split = new Map(l.view.split.map((s) => [s.work.startsWith('tool:') ? `tool ${s.work.slice(5)}` : s.work, s]));
  const out: Witnessed[] = [];
  for (const s of SURFACES) {
    const used = asked(s).map((r) => timed.get(r)).filter((t): t is Timed => !!t && answered(t) > 0);
    if (!used.length) continue;
    const worst = (k: 'p50' | 'p95' | 'p99'): number => Math.round(Math.max(...used.map((t) => t[k] ?? 0)));
    const per = asked(s).flatMap((r) => {
      const x = split.get(r);
      // The split counts refused calls too, which cost next to nothing, so its sums belong to the answered ones.
      const t = timed.get(r);
      const kept = t ? answered(t) / t.calls : 1;
      const n = Math.max(1, (x?.count ?? 0) * kept);
      return x && x.count > 0 ? [{ trips: x.tripPieces ? x.trips / Math.max(1, x.tripPieces * kept) : null, statements: x.statements / n, poolMs: (x.parts['pool'] ?? 0) / n, dbOwn: x.dbOwn === null ? null : x.dbOwn / n, own: (x.parts['own'] ?? 0) / n }] : [];
    });
    const most = (xs: readonly (number | null)[]): number | null => (xs.some((x) => x !== null) ? round(Math.max(...xs.flatMap((x) => (x === null ? [] : [x])))) : null);
    const trips = most(per.map((p) => p.trips));
    const statements = most(per.map((p) => p.statements));
    const poolMs = most(per.map((p) => p.poolMs));
    const dbOwn = most(per.map((p) => p.dbOwn));
    const own = most(per.map((p) => p.own));
    const b = BUDGETS[s.id] ?? { trips: Infinity, ...EVEN };
    const over = [
      ...(worst('p99') > budgetOf(s.id).p99 ? [`p99 ${worst('p99')} ms, over the bar of ${budgetOf(s.id).p99} ms`] : []),
      ...(trips !== null && trips > b.trips ? [`${trips} trips, over ${b.trips}`] : []),
      ...(dbOwn !== null && dbOwn > b.dbMs ? [`${dbOwn} ms in the database itself, over ${b.dbMs} ms`] : []),
      ...(own !== null && own > b.ownMs ? [`${own} ms of Vantage's own, over ${b.ownMs} ms`] : []),
    ];
    const mean = round(Math.max(...used.map((t) => t.ms / answered(t))));
    const room = model?.wire && model.database ? roomOf({ hubMs: mean, trips }, model.wire, model.database.tripMs) : undefined;
    out.push({ surface: s.id, calls: s.routes.reduce((n, r) => { const t = timed.get(r); return n + (t ? answered(t) : 0); }, 0), p50: worst('p50'), p95: worst('p95'), p99: worst('p99'), mean, ...(room ? { room } : {}), trips, statements, poolMs, dbOwn, own, over });
  }
  return out.sort((a, b) => b.p99 - a.p99);
}

if (import.meta.main) {
  const file = opt('ledger');
  const hub = opt('hub');
  const token = process.env['VANTAGE_SOURCE_TOKEN'];
  let ledger: Ledger;
  if (file) ledger = JSON.parse(readFileSync(file, 'utf8')) as Ledger;
  else if (hub && token) {
    const res = await fetch(`${hub.replace(/\/$/, '')}/api/v1/admin/load?hours=${opt('hours') ?? '168'}`, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`the hub answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    ledger = (await res.json()) as Ledger;
  } else {
    console.error('VANTAGE_SOURCE_TOKEN=<admin token> bun scripts/bench/witness.ts --hub <url> [--hours 168] | --ledger <file>');
    process.exit(2);
  }
  const model = JSON.parse(readFileSync(MODEL_FILE, 'utf8')) as Model;
  const seen = witness(ledger, model);
  console.log(`The last ${ledger.view.hours} hours, each surface people or agents used, slowest first:`);
  for (const w of seen) console.log(`${w.surface}: ${w.calls} calls, mean ${w.mean} ms, p50 ${w.p50} ms, p95 ${w.p95} ms, p99 ${w.p99} ms; a request: ${w.trips ?? 'unread'} trips, ${w.statements ?? 'unread'} statements, ${w.poolMs ?? 'unread'} ms its statements waited for a connection, ${w.dbOwn ?? 'unread'} ms in the database itself, ${w.own ?? 'unread'} ms of Vantage's own${w.room ? `\n  ${roomWords(w.room)}` : ''}${w.over.length ? `\n  over: ${w.over.join('; ')}` : ''}`);
  const left = seen.flatMap((w) => (w.room && !w.room.done ? [{ surface: w.surface, ms: w.room.oursMs, s: (w.room.oursMs * w.calls) / 1000 }] : [])).sort((a, b) => b.s - a.s);
  if (left.length) console.log(`Where a fix gives people and agents the most time back: ${left.slice(0, 10).map((x) => `${x.surface} ${round(x.s)} s (${x.ms} ms a call)`).join(', ')}`);
  const done = seen.filter((w) => w.room?.done).map((w) => w.surface);
  if (done.length) console.log(`Tuned out, less left than one round trip on the wire: ${done.join(', ')}`);
  const capacity = capacityOf(seen.flatMap((w) => (w.dbOwn !== null && w.own !== null ? [{ surface: w.surface, dbOwn: w.dbOwn, own: w.own }] : [])), model);
  if (capacity) console.log(capacityWords(capacity, "what each surface's costliest request took in the window"));
  if (opt('bench')) {
    const bench = JSON.parse(readFileSync(opt('bench')!, 'utf8')) as SurfaceTrace[];
    const beside = seen.flatMap((w) => {
      // A surface that sent no request on the bench, such as a chat timed through its line, has nothing to set beside.
      const r = bench.find((b) => b.surface === w.surface)?.requests.reduce<SurfaceTrace['requests'][number] | undefined>((a, b) => (!a || b.ms > a.ms ? b : a), undefined);
      return r && w.mean ? [{ surface: w.surface, ms: r.ms, trips: r.trips, w, times: r.ms / w.mean }] : [];
    });
    beside.sort((a, b) => Math.abs(Math.log(b.times)) - Math.abs(Math.log(a.times)));
    console.log(`The bench at one person beside this hub, furthest apart first: ${beside.map((b) => `${b.surface} ${b.ms} ms and ${b.trips} trips against ${b.w.mean} ms and ${b.w.trips ?? 'unread'}`).join('; ')}`);
  }
  const areas = ledger.view.areas;
  if (areas) console.log(`The hub's time by kind of work: ${Object.entries(areas).sort((a, b) => b[1] - a[1]).map(([k, ms]) => `${k} ${round(ms / 3_600_000)} h`).join(', ')}`);
  const unused = SURFACES.filter((s) => s.routes.length && !seen.some((w) => w.surface === s.id)).map((s) => s.id);
  if (unused.length) console.log(`Not used in the window: ${unused.join(', ')}`);
  if (opt('json')) writeFileSync(opt('json')!, JSON.stringify(seen, null, 1));
  console.log(JSON.stringify({ value: Math.max(0, ...seen.map((w) => w.p99)), over: seen.filter((w) => w.over.length).length }));
}
