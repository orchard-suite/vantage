/**
 * Needs a look (VAN-3107): what in a window of load is worth a person's
 * look, each with what we see, why it costs, and what you can do, worst
 * first. A budget passed or neared comes first; then patterns no budget
 * counts, each set where it was seen to cost a hub. The Health room and the
 * `load` text both say these.
 */
import { BUDGET_ADVICE, budgetFor, budgetState, type Budget, type BudgetKind } from './budgets.ts';
import type { LoadView, SplitLine, Timed } from './view.ts';
import { PARTS } from './work.ts';

export type SignalLevel = 'limit' | 'warn' | 'near' | 'watch';
export const LEVEL_ORDER: Record<SignalLevel, number> = { limit: 0, warn: 1, near: 2, watch: 3 };
export type SignalUnit = 'count' | 'percent' | 'ms' | 'bytes';

export interface LoadSignal {
  readonly level: SignalLevel;
  /** What it is about, as a person reads it. */
  readonly subject: string;
  readonly title: string;
  readonly value: number;
  readonly unit: SignalUnit;
  readonly budget?: { readonly kind: BudgetKind; readonly held: Budget; readonly name: string };
  readonly seen: string;
  readonly why: string;
  readonly fixes: readonly string[];
  /** The time it costs over the window, which orders signals of one level. */
  readonly ms: number;
}

const SLOW = { p95: 2_000, calls: 50, toolCalls: 20 };
const FAILING = { share: 0.05, calls: 50 };
const REFUSED = { share: 0.5, calls: 10_000 };
const LOUD = { share: 0.5, calls: 10_000 };
const HEAVY = { toolChars: 50_000, routeBytes: 512 * 1024, calls: 50 };
const BACKLOG = { due: 100, seconds: 300 };
const HOLDS_SLOT_MS = 30 * 60_000;
const THROTTLED = 50;
const STALL = { p99: 5_000, max: 60_000 };
const MEMORY = { share: 0.85, growth: 1.3, days: 5 };
const SURGE = 10;

export const count = (n: number): string => Math.round(n).toLocaleString('en-US');

export function bytes(n: number): string {
  if (n < 1024) return `${count(n)} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

/** A length of time as a person reads it. */
export function took(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m}m ${Math.round((ms % 60_000) / 1000)}s`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function said(value: number, unit: SignalUnit): string {
  if (unit === 'percent') return `${(value * 100).toFixed(value < 0.1 ? 1 : 0)}%`;
  if (unit === 'bytes') return bytes(value);
  if (unit === 'ms') return took(value);
  return count(value);
}

/** Where most of a kind of work's time went, said in a few words. */
export function splitSaid(s: SplitLine | undefined): string {
  if (!s || !s.count) return '';
  const parts = [...PARTS, 'own' as const].map((p) => [p, s.parts[p] ?? 0] as const).filter(([, ms]) => ms > 0).sort((a, b) => b[1] - a[1]);
  const top = parts[0];
  if (!top) return '';
  const word: Record<string, string> = { db: 'the database', files: 'the file store', render: 'drawing', search: 'search', outbound: 'calls out', own: "the hub's own code" };
  const each = s.work.startsWith('job:') ? 'a run' : 'a call';
  const per = top[1] / s.count;
  const wall = s.ms / s.count;
  const statements = top[0] === 'db' && s.statements ? `, ${count(s.statements / s.count)} statements` : '';
  // A part's time adds up the calls it made side by side, so it can pass the work's own time: say both, never the sum as if it were the wait.
  if (per > wall) return ` Most of its time is ${word[top[0]]}: ${took(wall)} ${each}, in which ${took(per)} of ${word[top[0]]} ran side by side${statements}.`;
  return ` Most of its time is ${word[top[0]]} (${took(per)} ${each}${statements}).`;
}

export function loadSignals(v: LoadView): LoadSignal[] {
  const out: LoadSignal[] = [];
  const splits = new Map(v.split.map((s) => [s.work, s]));
  const held = (kind: BudgetKind, name: string, label: string, used: number, title: string, seen: string, ms: number) => {
    const budget = budgetFor(v.budgets, kind, name);
    if (!budget) return;
    const state = budgetState(used, budget);
    if (state === 'ok') return;
    out.push({ level: state, subject: label, title, value: used, unit: 'count', budget: { kind, held: budget, name }, seen, why: BUDGET_ADVICE[kind].why, fixes: BUDGET_ADVICE[kind].fixes, ms });
  };

  const totalCalls = v.callers.reduce((s, c) => s + c.calls, 0);
  for (const c of v.callers) {
    const peak = v.use.calls[c.id]?.peak ?? 0;
    if (!c.id.startsWith('person:')) held('calls', c.id, c.label, peak, 'Calls in an hour', `${c.label} made ${count(peak)} calls in its fullest hour.`, c.ms);
    const share = totalCalls ? c.calls / totalCalls : 0;
    if (!c.id.startsWith('person:') && c.calls >= LOUD.calls && share >= LOUD.share)
      out.push({
        level: 'watch', subject: c.label, title: 'Most of all traffic', value: share, unit: 'percent', ms: c.ms,
        seen: `${c.label} made ${count(c.calls)} of ${count(totalCalls)} calls${c.routes[0] ? `, most of them ${c.routes[0].route} (${count(c.routes[0].calls)})` : ''}.`,
        why: 'Every call takes a database connection and a slot on a web pod, so one loud caller is what everyone else waits behind.',
        fixes: ['Ask for many things in one call where the API takes a batch.', 'Give it a budget on calls, so it is told to slow down before others feel it.'],
      });
  }
  for (const w of v.writes) {
    const peak = v.use.changes[w.source]?.peak ?? 0;
    held('changes', w.source, w.label, peak, 'Item events in an hour', `${w.label} wrote ${count(peak)} item events in its fullest hour.`, 0);
  }
  for (const s of v.census?.spaces ?? []) held('items', s.slug, s.name, s.items, 'Items held', `${s.name} holds ${count(s.items)} items.`, 0);

  const slowOf = (t: Timed, kind: 'route' | 'tool') => {
    const min = kind === 'tool' ? SLOW.toolCalls : SLOW.calls;
    if (t.p95 !== null && t.p95 >= SLOW.p95 && t.calls >= min)
      out.push({
        level: 'watch', subject: t.name, title: kind === 'tool' ? 'Slow agent tool' : 'Slow answers', value: t.p95, unit: 'ms', ms: t.ms,
        seen: `${t.name} answered ${count(t.calls)} times: half within ${took(t.p50 ?? 0)}, 95 in 100 within ${took(t.p95)}, the slowest in ${took(t.max)}.${splitSaid(splits.get(kind === 'tool' ? `tool:${t.name}` : t.name))}`,
        why: 'A slow call holds a database connection while it runs, and the pool each web pod has is small, so one slow call makes others wait.',
        fixes: ['Read the slowest calls below to see which one and where its time went.', 'If the database takes the time, look for a statement run once per row, or one that reads a whole table.'],
      });
    const failed = t.errors;
    if (t.calls >= FAILING.calls && failed / t.calls >= FAILING.share)
      out.push({
        level: 'watch', subject: t.name, title: kind === 'tool' ? 'Agent tool fails often' : 'Server errors', value: failed / t.calls, unit: 'percent', ms: t.ms,
        seen: `${count(failed)} of ${count(t.calls)} calls to ${t.name} failed.`,
        why: kind === 'tool' ? 'An agent that is refused tries again, often with a bigger ask, and pays for both.' : 'A person who gets an error asks again, and may not come back.',
        fixes: kind === 'tool' ? ['Read the hub log for the tool\'s refusals; a refusal that teaches names its guide topic.', 'If agents ask for something the tool cannot do, say so in the tool\'s guide topic.'] : ['Read the hub log for request.failed lines on this route.'],
      });
    if (kind === 'route' && t.calls >= REFUSED.calls && t.extra / t.calls >= REFUSED.share)
      out.push({
        level: 'watch', subject: t.name, title: 'Mostly refused or not found', value: t.extra / t.calls, unit: 'percent', ms: t.ms,
        seen: `${count(t.extra)} of ${count(t.calls)} calls to ${t.name} were answered 4xx.`,
        why: 'A call answered "not found" still costs a sign-in check, a database read, and a slot on a web pod.',
        fixes: ['When a client asks whether something exists before it sends it, have it send and let the hub skip what it holds.', 'Find the caller in Callers below and ask its owner.'],
      });
    const per = t.calls ? t.bytes / t.calls : 0;
    if (t.calls >= HEAVY.calls && ((kind === 'tool' && per >= HEAVY.toolChars) || (kind === 'route' && per >= HEAVY.routeBytes)))
      out.push({
        level: 'watch', subject: t.name, title: kind === 'tool' ? 'Heavy answers to agents' : 'Heavy answers', value: per, unit: kind === 'tool' ? 'count' : 'bytes', ms: t.ms,
        seen: kind === 'tool' ? `${t.name} answered ${count(per)} characters a call on average.` : `${t.name} answered ${bytes(per)} a call on average.`,
        why: kind === 'tool' ? 'An agent pays for every character it reads, on every turn after.' : 'A big answer costs the hub time to read, shape, and send.',
        fixes: kind === 'tool' ? ['Answer the part asked for and name the call that reads more (VAN-0002).'] : ['Page the answer, or send what changed.'],
      });
  };
  for (const r of v.routes) slowOf(r, 'route');
  for (const t of v.tools) slowOf(t, 'tool');

  for (const j of v.jobs) {
    if (j.due >= BACKLOG.due || (j.oldestDue ?? 0) >= BACKLOG.seconds)
      out.push({
        level: 'warn', subject: j.name, title: 'Jobs waiting', value: j.due, unit: 'count', ms: j.ms,
        seen: `${count(j.due)} ${j.name} jobs are due and not taken; the oldest has waited ${took((j.oldestDue ?? 0) * 1000)}.`,
        why: `What these jobs do (pictures, search, mirrors) is behind until the queue drains. The worker runs ${v.settings.workerSlots} at a time.`,
        fixes: ['See which jobs hold a slot now, below.', 'Run more worker slots (WORKER_CONCURRENCY) or another worker pod.'],
      });
    if (j.max >= HOLDS_SLOT_MS)
      out.push({
        level: 'watch', subject: j.name, title: 'Holds a worker slot for long', value: j.max, unit: 'ms', ms: j.ms,
        seen: `One ${j.name} job ran ${took(j.max)}; 95 in 100 finish within ${took(j.p95 ?? 0)}.${splitSaid(splits.get(`job:${j.name}`))}`,
        why: `A worker runs ${v.settings.workerSlots} jobs at a time; a job that runs for hours leaves the rest to share fewer.`,
        fixes: ['Split the work into jobs that each do a part and queue the next.', 'If it waits on a throttled service, see Calls out below.'],
      });
    if (j.calls >= 20 && j.errors / j.calls >= FAILING.share)
      out.push({ level: 'watch', subject: j.name, title: 'Jobs fail often', value: j.errors / j.calls, unit: 'percent', ms: j.ms, seen: `${count(j.errors)} of ${count(j.calls)} ${j.name} runs failed; ${count(j.extra)} runs were retries.`, why: 'A failed job runs again, so it costs twice, and what it does is late.', fixes: ['Read the failed jobs on the Jobs page for their error.'] });
    if (j.lost + j.reclaimed > 0)
      out.push({ level: 'watch', subject: j.name, title: 'Leases lost', value: j.lost + j.reclaimed, unit: 'count', ms: j.ms, seen: `${j.name}: ${count(j.lost)} leases lost and ${count(j.reclaimed)} jobs taken back from a worker that went quiet.`, why: 'A job taken back runs again from the start: the work before is lost, and two workers may run it at once.', fixes: ['A worker that stops answering is usually out of CPU or memory, or restarted: see Processes below.', 'Raise JOB_LEASE_SECONDS if jobs hold the event loop for long stretches.'] });
  }
  for (const r of v.running)
    if (r.seconds * 1000 >= HOLDS_SLOT_MS)
      out.push({ level: 'warn', subject: r.kind, title: 'Running for long now', value: r.seconds * 1000, unit: 'ms', ms: r.seconds * 1000, seen: `A ${r.kind} job has run ${took(r.seconds * 1000)} on ${r.by || 'a worker'}.`, why: 'It holds one of the worker\'s slots the whole time.', fixes: ['Read its log on the Jobs page; it may be waiting on a service that throttles it.'] });

  for (const o of v.outbound)
    if (o.extra >= THROTTLED)
      out.push({ level: 'watch', subject: o.name, title: 'Throttled', value: o.extra, unit: 'count', ms: o.ms, seen: `${o.name} answered "too many requests" ${count(o.extra)} times of ${count(o.calls)} calls.`, why: 'Each throttled call is tried again later, and the job that made it holds its slot while it waits.', fixes: ['Send in bigger batches, less often.', 'Ask the service for a higher rate.'] });
  for (const f of v.files)
    if ((f.p99 ?? 0) >= STALL.p99 || f.max >= STALL.max)
      out.push({ level: 'watch', subject: `file store ${f.name}`, title: 'File store stalls', value: f.max, unit: 'ms', ms: f.ms, seen: `A file store ${f.name} took ${took(f.max)}; 99 in 100 within ${took(f.p99 ?? 0)}, over ${count(f.calls)} calls.`, why: 'A request that waits on the file store holds its web slot and its database connection the whole time.', fixes: ['Look at the file store\'s own latency and throttling at the times of the slowest calls below.', 'A network share stalls under many small operations at once: fewer, bigger writes help.'] });

  for (const p of v.processes)
    if (p.limit && p.peakRss >= p.limit * MEMORY.share)
      out.push({ level: 'warn', subject: `${p.role} ${p.instance}`, title: 'Memory near its limit', value: p.peakRss / p.limit, unit: 'percent', ms: 0, seen: `${p.role} ${p.instance} used up to ${bytes(p.peakRss)} of its ${bytes(p.limit)} limit.`, why: 'Past its limit the process is killed and starts again, and what it was doing is lost.', fixes: ['Raise the pod\'s memory request and limit to what it uses, so the node keeps room for it.', 'If it grows day by day, see Memory by day below.'] });
  for (const [role, days] of Object.entries(v.memoryByDay)) {
    const first = days[0];
    const last = days[days.length - 1];
    if (days.length >= MEMORY.days && first && last && last.peak >= first.peak * MEMORY.growth)
      out.push({ level: 'watch', subject: role, title: 'Memory grows day by day', value: last.peak / first.peak - 1, unit: 'percent', ms: 0, seen: `The most memory a ${role} used in a day went from ${bytes(first.peak)} on ${first.day} to ${bytes(last.peak)} on ${last.day}.`, why: 'Memory that grows across restarts is work that grows with the data, or something kept that is never let go.', fixes: ['Compare it with the growth of what the hub holds, under Data.'] });
  }
  const days = v.census?.eventsPerDay ?? [];
  const sorted = [...days].map((d) => d.count).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  for (const d of days)
    if (median > 0 && d.count >= median * SURGE && d.count >= 10_000)
      out.push({ level: 'watch', subject: d.day, title: 'A day wrote many events', value: d.count, unit: 'count', ms: 0, seen: `${d.day} wrote ${count(d.count)} item events; a usual day writes ${count(median)}.`, why: 'Every event is kept for good and read again whenever its item is folded, so one import day grows the database for good.', fixes: ['Give mirrors a budget on item events, so a large import is spread over hours.'] });
  const c = v.census;
  if (c?.databaseWeekAgo && c.database >= c.databaseWeekAgo * 1.2)
    out.push({ level: 'watch', subject: 'database', title: 'Database grew fast', value: c.database / c.databaseWeekAgo - 1, unit: 'percent', ms: 0, seen: `The database went from ${bytes(c.databaseWeekAgo)} to ${bytes(c.database)} in a week; ${c.tables[0] ? `${c.tables[0].name} is the largest table at ${bytes(c.tables[0].bytes)}.` : ''}`, why: 'A bigger database reads more from disk, and the disk\'s operations a second are shared.', fixes: ['See Data below for the spaces and sources that grew.', 'See Cleanup for what could be let go.'] });

  return out.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || b.ms - a.ms);
}
