#!/usr/bin/env bun
/**
 * The witness (VAN-0012, VAN-0020): how fast each surface is for the people
 * who use the busiest hub, read from its own load ledger (VAN-3107). Each
 * surface's p50, p95, and p99 stand against the bar, and one request's
 * trips, the database's own time, and Vantage's own time against its
 * budgets (surface-budgets.ts), beside its statements and what they waited
 * for a free connection. Nothing is copied and nothing is loaded: it reads
 * what real people's requests cost, as numbers. It ends with the hub's time
 * by kind of work, the jobs and loops people share the database with.
 *
 *   VANTAGE_SOURCE_TOKEN=<admin token> bun scripts/bench/witness.ts --hub https://hub.example.com [--hours 168] [--json out.json]
 *   bun scripts/bench/witness.ts --ledger ledger.json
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
import { SURFACES } from './perf/surfaces.ts';

interface Timed {
  readonly name: string;
  readonly calls: number;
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
export function witness(l: Ledger): Witnessed[] {
  const timed = new Map([...l.view.routes.map((r) => [r.name, r] as const), ...l.view.tools.map((t) => [`tool ${t.name}`, t] as const)]);
  const split = new Map(l.view.split.map((s) => [s.work.startsWith('tool:') ? `tool ${s.work.slice(5)}` : s.work, s]));
  const out: Witnessed[] = [];
  for (const s of SURFACES) {
    const used = s.routes.map((r) => timed.get(r)).filter((t): t is Timed => !!t && t.calls > 0);
    if (!used.length) continue;
    const worst = (k: 'p50' | 'p95' | 'p99'): number => Math.round(Math.max(...used.map((t) => t[k] ?? 0)));
    const per = s.routes.flatMap((r) => {
      const x = split.get(r);
      return x && x.count > 0 ? [{ trips: x.tripPieces ? x.trips / x.tripPieces : null, statements: x.statements / x.count, poolMs: (x.parts['pool'] ?? 0) / x.count, dbOwn: x.dbOwn === null ? null : x.dbOwn / x.count, own: (x.parts['own'] ?? 0) / x.count }] : [];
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
    out.push({ surface: s.id, calls: used.reduce((n, t) => n + t.calls, 0), p50: worst('p50'), p95: worst('p95'), p99: worst('p99'), trips, statements, poolMs, dbOwn, own, over });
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
  const seen = witness(ledger);
  console.log(`The last ${ledger.view.hours} hours, each surface people or agents used, slowest first:`);
  for (const w of seen) console.log(`${w.surface}: ${w.calls} calls, p50 ${w.p50} ms, p95 ${w.p95} ms, p99 ${w.p99} ms; a request: ${w.trips ?? 'unread'} trips, ${w.statements ?? 'unread'} statements, ${w.poolMs ?? 'unread'} ms its statements waited for a connection, ${w.dbOwn ?? 'unread'} ms in the database itself, ${w.own ?? 'unread'} ms of Vantage's own${w.over.length ? `\n  over: ${w.over.join('; ')}` : ''}`);
  const areas = ledger.view.areas;
  if (areas) console.log(`The hub's time by kind of work: ${Object.entries(areas).sort((a, b) => b[1] - a[1]).map(([k, ms]) => `${k} ${round(ms / 3_600_000)} h`).join(', ')}`);
  const unused = SURFACES.filter((s) => s.routes.length && !seen.some((w) => w.surface === s.id)).map((s) => s.id);
  if (unused.length) console.log(`Not used in the window: ${unused.join(', ')}`);
  if (opt('json')) writeFileSync(opt('json')!, JSON.stringify(seen, null, 1));
  console.log(JSON.stringify({ value: Math.max(0, ...seen.map((w) => w.p99)), over: seen.filter((w) => w.over.length).length }));
}
