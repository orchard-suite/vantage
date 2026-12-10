/**
 * Every list in the Health room (VAN-3107), each in a fold: routes and agent
 * tools with their timings, callers, where the time of each kind of work
 * goes, the slowest single calls, jobs, calls out, the file store, item
 * events by source, processes, and what the hub holds from the census, with
 * what cleanup would free.
 */
import { PARTS } from '../load/work.ts';
import type { JobLine, LoadView, Timed } from '../load/view.ts';
import type { CensusView } from '../load/view-census.ts';
import { bytes, count, took } from '../load/signals.ts';

/** A table cell: plain text, a name with a line or lines under it, a number with a small note, a number past its line, or a bar split by part. */
export type LoadCell =
  | string
  | { readonly name: string; readonly sub?: string; readonly lines?: readonly string[] }
  | { readonly text: string; readonly small: string }
  | { readonly over: string }
  | { readonly split: readonly { readonly part: string; readonly pct: number }[] };

export interface LoadTable {
  readonly cols: string;
  readonly head: readonly string[];
  readonly rows: readonly (readonly LoadCell[])[];
  readonly none: string;
}

/** A spark of one value a day: each bar's height and what it says on hover. */
export interface LoadSpark {
  readonly label: string;
  readonly aria: string;
  readonly bars: readonly { readonly pct: number; readonly title: string }[];
  readonly small: string;
}

/** One block inside a fold, in order. */
export type LoadBlock =
  | { readonly table: LoadTable }
  | { readonly h3: string }
  | { readonly stats: readonly (readonly [string, string])[] }
  | { readonly key: readonly { readonly part: string; readonly label: string }[] }
  | { readonly spark: LoadSpark }
  | { readonly note: string };

export interface LoadFold {
  readonly id: string;
  readonly title: string;
  readonly about: string;
  readonly n: string;
  readonly open: boolean;
  readonly blocks: readonly LoadBlock[];
}

type Cell = LoadCell;

/** An hour or a day in the estate's time zone. */
export function whenSaid(iso: string, zone: string, as: 'hour' | 'day' | 'minute'): string {
  const opts: Intl.DateTimeFormatOptions = as === 'day' ? { month: 'short', day: 'numeric' } : as === 'hour' ? { month: 'short', day: 'numeric', hour: 'numeric' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
  try {
    return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: zone }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }).format(new Date(iso));
  }
}

const grid = (cols: string, head: readonly string[], rows: readonly (readonly Cell[])[], none: string): LoadBlock => ({ table: { cols, head, rows, none } });

function fold(id: string, title: string, about: string, n: number | string, blocks: readonly LoadBlock[], open = false): LoadFold {
  return { id, title, about, n: n ? String(n) : '', open, blocks };
}

const ms = (n: number | null): string => (n === null ? '' : took(n));
const pct = (part: number, of: number): string => (of && part ? `${((part / of) * 100).toFixed(part / of < 0.1 ? 1 : 0)}%` : '');
const name = (s: string, sub = ''): Cell => (sub ? { name: s, sub } : { name: s });
const small = (text: string, note: string): Cell => (note ? { text, small: note } : text);
const LIMIT = 60;

/** Calls, the time they took at each share, the time in all, failures, and size: one row per route or tool. */
function timings(list: readonly Timed[], size: (t: Timed) => string, sizeHead: string, refusedHead = ''): LoadBlock[] {
  const head = ['Name', 'Calls', 'p50', 'p95', 'p99', 'Slowest', 'Time in all', 'Failed', ...(refusedHead ? [refusedHead] : []), sizeHead];
  const rows = list.slice(0, LIMIT).map((t) => [name(t.name), count(t.calls), ms(t.p50), ms(t.p95), ms(t.p99), took(t.max), took(t.ms), pct(t.errors, t.calls), ...(refusedHead ? [pct(t.extra, t.calls)] : []), size(t)]);
  return [grid(`minmax(220px,2fr) repeat(${head.length - 1},minmax(64px,1fr))`, head, rows, 'Nothing in this window.')];
}

function callers(v: LoadView): LoadBlock[] {
  const total = v.callers.reduce((s, c) => s + c.calls, 0);
  const rows = v.callers.slice(0, LIMIT).map((c): Cell[] => [{ name: c.label, sub: c.id, ...(c.routes.length ? { lines: [c.routes.map((r) => `${r.route} ${count(r.calls)}`).join(' · ')] } : {}) }, count(c.calls), pct(c.calls, total), took(c.ms), pct(c.errors, c.calls), c.refused ? count(c.refused) : '', bytes(c.bytes)]);
  return [grid('minmax(260px,3fr) repeat(6,minmax(64px,1fr))', ['Caller', 'Calls', 'Share', 'Time', 'Failed', 'Refused', 'Sent'], rows, 'Nobody called in this window.')];
}

const PART_WORDS: Record<string, string> = { db: 'Database', files: 'File store', render: 'Drawing', search: 'Search', outbound: 'Calls out', own: 'Own code' };

function split(v: LoadView): LoadBlock[] {
  const keys = [...PARTS, 'own'] as const;
  const rows = v.split.slice(0, LIMIT).map((s): Cell[] => {
    const of = s.count || 1;
    const label = s.work === 'background' ? 'Outside any request or job' : s.work;
    const bar: Cell = { split: keys.filter((k) => s.parts[k]).map((k) => ({ part: k, pct: Number(((s.parts[k] / (s.ms || 1)) * 100).toFixed(1)) })) };
    return [name(label), s.count ? count(s.count) : '', took(s.ms / of), bar, ...keys.map((k) => (s.parts[k] ? took(s.parts[k] / of) : '')), s.statements ? count(s.statements / of) : '', s.rows ? count(s.rows / of) : ''];
  });
  return [
    { key: keys.map((k) => ({ part: k, label: PART_WORDS[k]! })) },
    grid(`minmax(220px,2fr) repeat(2,minmax(64px,1fr)) minmax(120px,1.5fr) repeat(${keys.length + 2},minmax(64px,1fr))`, ['Work', 'Pieces', 'Each', 'Split', ...keys.map((k) => PART_WORDS[k]!), 'Statements', 'Rows'], rows, 'Nothing measured in this window.'),
  ];
}

function slow(v: LoadView, zone: string): LoadBlock[] {
  const rows = v.slow.map((s) => {
    const parts = Object.entries(s.parts).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${PART_WORDS[k] ?? k} ${took(n)}`).join(', ');
    return [name(s.name, parts), whenSaid(s.at, zone, 'minute'), s.caller, took(s.ms), s.status === null ? s.kind : String(s.status)];
  });
  return [grid('minmax(260px,3fr) minmax(110px,1fr) minmax(140px,1.4fr) 80px 70px', ['What, and where its time went', 'When', 'Caller', 'Took', 'Status'], rows, 'No call took two seconds or more in this window.')];
}

function jobs(v: LoadView): LoadBlock[] {
  const rows = v.jobs.map((j: JobLine): Cell[] => [name(j.name), count(j.calls), j.errors ? count(j.errors) : '', j.extra ? count(j.extra) : '', ms(j.p50), ms(j.p95), took(j.max), ms(j.wait.p95), j.wait.max ? took(j.wait.max) : '', j.due ? count(j.due) : '', j.oldestDue !== null ? took(j.oldestDue * 1000) : '', j.lost ? { over: count(j.lost) } : '']);
  return [
    grid('minmax(180px,2fr) repeat(11,minmax(60px,1fr))', ['Kind', 'Ran', 'Failed', 'Retries', 'p50', 'p95', 'Longest', 'Wait p95', 'Longest wait', 'Due now', 'Oldest due', 'Leases lost'], rows, 'No job ran in this window.'),
    ...(v.running.length ? [{ h3: 'Running now' }, grid('minmax(180px,2fr) minmax(100px,1fr) minmax(160px,1.5fr)', ['Kind', 'Running for', 'Worker'], v.running.map((r) => [name(r.kind, r.id), took(r.seconds * 1000), r.by]), '')] : []),
    { note: `${v.settings.workerSlots} job slots per worker. Finished jobs are kept ${v.settings.historyDays} days.` },
  ];
}

function outbound(v: LoadView): LoadBlock[] {
  const rows = v.outbound.slice(0, LIMIT).map((t): Cell[] => [name(t.name), count(t.calls), ms(t.p50), ms(t.p95), took(t.max), took(t.ms), pct(t.errors, t.calls), t.extra ? { over: count(t.extra) } : '']);
  return [grid('minmax(220px,2fr) repeat(7,minmax(64px,1fr))', ['Host', 'Calls', 'p50', 'p95', 'Slowest', 'Time in all', 'Failed', 'Throttled'], rows, 'The hub called nothing outside in this window.')];
}

function files(v: LoadView): LoadBlock[] {
  const rows = v.files.map((t) => [name(t.name), count(t.calls), ms(t.p50), ms(t.p95), ms(t.p99), took(t.max), took(t.ms), pct(t.errors, t.calls), bytes(t.bytes)]);
  return [grid('minmax(120px,1fr) repeat(8,minmax(64px,1fr))', ['Operation', 'Calls', 'p50', 'p95', 'p99', 'Slowest', 'Time in all', 'Failed', 'Moved'], rows, 'The file store was not used in this window.')];
}

function writes(v: LoadView): LoadBlock[] {
  const total = v.writes.reduce((s, w) => s + w.events, 0);
  const rows = v.writes.map((w) => [name(w.label, w.source), count(w.events), pct(w.events, total), count(w.created)]);
  return [grid('minmax(240px,3fr) repeat(3,minmax(80px,1fr))', ['Source', 'Item events', 'Share', 'Items made'], rows, 'Nothing changed an item in this window.')];
}

function refusals(v: LoadView): LoadBlock[] {
  const rows = v.refusals.slice(0, LIMIT).map((r) => [name(r.reason, r.tool), count(r.calls), pct(r.calls, r.toolCalls)]);
  return [grid('minmax(320px,4fr) repeat(2,minmax(80px,1fr))', ['Reason', 'Refused', 'Of its calls'], rows, 'No call was refused in this window.')];
}

/** A spark of one value a day. */
function spark<T extends { readonly day: string }>(label: string, list: readonly T[], value: (d: T) => number, say: (n: number) => string, note: string): LoadSpark {
  const top = Math.max(1, ...list.map(value));
  return { label, aria: `${label}: ${list.map((d) => `${d.day} ${say(value(d))}`).join(', ')}`, bars: list.map((d) => ({ pct: Number(((value(d) / top) * 100).toFixed(1)), title: `${d.day}: ${say(value(d))}` })), small: list.length ? note : '' };
}

function processes(v: LoadView, zone: string): LoadBlock[] {
  const rows = v.processes.map((p) => [name(p.role, p.instance), p.samples ? `${((p.cpuMs / (p.samples * 60_000)) * 100).toFixed(0)}%` : '', bytes(p.meanRss), bytes(p.peakRss), p.limit ? small(bytes(p.limit), pct(p.peakRss, p.limit)) : '', whenSaid(p.last, zone, 'hour')]);
  const roles = Object.entries(v.memoryByDay);
  return [
    grid('minmax(220px,2fr) repeat(5,minmax(80px,1fr))', ['Process', 'CPU of a core', 'Memory, mean', 'Memory, most', 'Limit', 'Last seen'], rows, 'No process has reported yet.'),
    ...(roles.length ? [{ h3: 'Most memory each day' }, ...roles.map(([role, list]): LoadBlock => ({ spark: spark(role, list, (d) => d.peak, bytes, list.length ? `${bytes(list[0]!.peak)} to ${bytes(list[list.length - 1]!.peak)}` : '') }))] : []),
  ];
}

const growth = (now: number, then: number | null): string => (then === null || !then ? '' : now === then ? '0' : `${now > then ? '+' : ''}${(((now - then) / then) * 100).toFixed(1)}%`);

function database(c: CensusView): LoadBlock[] {
  const rows = c.tables.slice(0, LIMIT).map((t) => [name(t.name), count(t.rows), bytes(t.bytes), t.weekAgo === null ? '' : `${t.bytes >= t.weekAgo ? '+' : '-'}${bytes(Math.abs(t.bytes - t.weekAgo))}`, t.dead ? small(count(t.dead), pct(t.dead, t.rows + t.dead)) : '']);
  const stats: (readonly [string, string])[] = [[bytes(c.database), 'in all'], ...(c.databaseWeekAgo !== null ? [[growth(c.database, c.databaseWeekAgo), `since ${c.weekAgoDay ?? ''}`] as const] : [])];
  return [{ stats }, grid('minmax(200px,2fr) repeat(4,minmax(80px,1fr))', ['Table', 'Rows, about', 'Size', 'In a week', 'Dead rows'], rows, 'No tables counted.')];
}

function data(c: CensusView): LoadBlock[] {
  const bySource = grid('minmax(200px,2fr) repeat(5,minmax(80px,1fr))', ['Source', 'Workspaces', 'Items', 'Item events', 'Files', 'On disk'], c.sources.map((s) => [name(s.source), count(s.workspaces), count(s.items), count(s.events), count(s.files), bytes(s.disk)]), 'Nothing counted.');
  const spaces = [...c.spaces].sort((a, b) => b.events + b.items - (a.events + a.items)).slice(0, LIMIT);
  const bySpace = grid(
    'minmax(220px,2.4fr) repeat(7,minmax(70px,1fr))',
    ['Workspace', 'Items', 'Item events', 'Events a week', 'Documents', 'Versions', 'Files', 'On disk'],
    spaces.map((s) => [
      name(s.name, `${s.slug} · ${s.source}${s.mirror ? ` (${s.mirror})` : ''}${s.disabledAt ? ' · disabled' : ''}`),
      count(s.items),
      small(count(s.events), bytes(s.eventBytes)),
      s.weekAgo ? count(s.events - s.weekAgo.events) : '',
      count(s.documents),
      count(s.versions),
      s.files ? small(count(s.files), bytes(s.fileBytes)) : '',
      bytes(s.disk),
    ]),
    'No workspace counted.',
  );
  const perDay = (list: CensusView['eventsPerDay'], label: string): LoadBlock => ({ spark: spark(label, list, (d) => d.count, count, `most ${count(Math.max(1, ...list.map((d) => d.count)))} a day`) });
  const types = grid('minmax(200px,2fr) repeat(3,minmax(80px,1fr))', ['Event type', 'Events', 'Data', 'From mirrors'], c.eventTypes.slice(0, LIMIT).map((t) => [name(t.type), count(t.count), bytes(t.bytes), pct(t.mirrored, t.count)]), 'No item events.');
  return [{ h3: 'By source' }, bySource, { h3: 'Each day, the last 30' }, perDay(c.eventsPerDay, 'Item events'), perDay(c.itemsPerDay, 'Items made'), { h3: 'By workspace' }, bySpace, { h3: 'Item events by type' }, types];
}

function store(c: CensusView): LoadBlock[] {
  const spaces = [...c.spaces].filter((s) => s.disk > 0).sort((a, b) => b.disk - a.disk).slice(0, LIMIT);
  const kinds = [...new Set(spaces.flatMap((s) => Object.keys(s.parts)))] as (keyof (typeof spaces)[number]['parts'])[];
  const stats: (readonly [string, string])[] = [...(c.store ? [[bytes(c.store.used), "used on the store's disk"] as const, [bytes(c.store.size), 'its size'] as const] : []), [bytes(c.named), 'the hub names']];
  return [{ stats }, grid(`minmax(220px,2fr) repeat(${kinds.length + 1},minmax(70px,1fr))`, ['Workspace', ...kinds.map((k) => k[0]!.toUpperCase() + k.slice(1)), 'In all'], spaces.map((s) => [name(s.name, s.slug), ...kinds.map((k) => (s.parts[k] ? bytes(s.parts[k]!) : '')), bytes(s.disk)]), 'Nothing on the file store.')];
}

function cleanup(c: CensusView): LoadBlock[] {
  const rows = c.cleanup.map((l) => [name(l.what, l.seen), count(l.count), l.bytes === null ? 'Unknown' : bytes(l.bytes), l.fix]);
  return [
    grid('minmax(260px,3fr) minmax(80px,1fr) minmax(90px,1fr) minmax(200px,2.4fr)', ['What', 'How many', 'Would free', 'What you can do'], rows, 'Nothing to clean up.'),
    { h3: 'Jobs kept' },
    grid('minmax(140px,1fr) repeat(3,minmax(80px,1fr))', ['Jobs', 'Count', 'Payloads and logs', 'Oldest'], c.jobs.map((j) => [name(j.state), count(j.count), bytes(j.bytes), `${count(j.oldestDays)} days`]), ''),
  ];
}

/** Every list in the Health room, each a fold. */
export function everyList(v: LoadView, zone: string): LoadFold[] {
  const c = v.census;
  const none: LoadBlock[] = [{ note: 'Not counted yet. The hub counts what it holds each night, or press Count now.' }];
  const avg = (t: Timed, unit: (n: number) => string) => (t.calls ? unit(t.bytes / t.calls) : '');
  return [
    fold('routes', 'Routes', 'Each page and API route: how often, how long at each share of calls, and how much it sent.', v.routes.length, timings(v.routes, (t) => avg(t, bytes), 'Sent each', 'Refused')),
    fold('tools', 'Agent tools', 'Each tool agents called, and how many characters each answer held.', v.tools.length, timings(v.tools, (t) => avg(t, (n) => `${count(n)} chars`), 'Answer each')),
    fold('refusals', 'Refusals', 'Why agent calls were refused, by tool and reason, and the share of the calls to that tool.', v.refusals.length, refusals(v)),
    fold('callers', 'Callers', 'Who called: people, agents, tokens, connector clients, and the connector pool, with their busiest routes.', v.callers.length, callers(v)),
    fold('split', 'Where the time goes', 'For each kind of work, how its time split between the database, the file store, drawing, search, calls out, and its own code.', v.split.length, split(v)),
    fold('slow', 'Slowest calls', 'The slowest single requests, tool calls, and jobs, and where their time went.', v.slow.length, slow(v, zone)),
    fold('jobs', 'Jobs', 'Each kind of background job: how long it ran and waited, how often it failed or tried again, and what waits now.', v.jobs.length, jobs(v)),
    fold('outbound', 'Calls out', 'Each host the hub called, and how often it was told to slow down.', v.outbound.length, outbound(v)),
    fold('files', 'File store', 'Each kind of file store operation and how long it took.', v.files.length, files(v)),
    fold('writes', 'Item changes by source', 'Who wrote item events: people, agents, the hub, and each connector.', v.writes.length, writes(v)),
    fold('processes', 'Processes', 'Each web pod, worker, and connector pool: CPU, memory, and its limit, and memory day by day.', v.processes.length, processes(v, zone)),
    fold('database', 'Database', 'Its size, and each table: rows, size with its indexes, growth in a week, and dead rows.', c ? c.tables.length : '', c ? database(c) : none),
    fold('data', 'Data', 'What each source and workspace holds, and what is written each day.', c ? c.spaces.length : '', c ? data(c) : none),
    fold('store', 'File store holdings', 'What each workspace keeps on the file store, by kind.', '', c ? store(c) : none),
    fold('cleanup', 'Cleanup', 'What could go, and what it would free.', c ? c.cleanup.length : '', c ? cleanup(c) : none, Boolean(c?.cleanup.length)),
  ];
}
