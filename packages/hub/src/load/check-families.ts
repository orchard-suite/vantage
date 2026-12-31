/**
 * Every check the Health room holds (VAN-3107), family by family: what is
 * measured of each route, tool, caller, job, loop, listener, host, file
 * operation, source, process, pool, table, and space, what each number is
 * held to, and what it says when it is not fine. The numbers the hub ships
 * are the ones a hub was seen to hurt at; a budget an admin set takes
 * their place where there is one (budgets.ts). The judge is checks.ts.
 */
import { BUDGET_ADVICE, BUDGET_KINDS, EVERY, P99_MS, budgetFor, type BudgetKind } from './budgets.ts';
import { check, type Advice, type Check, type MeasureSpec } from './checks.ts';
import { BACKGROUND } from './load.ts';
import { bytes, count, said, splitSaid, took } from './signals.ts';
import type { DayField, History, Series } from './view-days.ts';
import type { LoadView, Timed } from './view.ts';
import { AREAS, isPerson, type Area } from './work.ts';
import { kindOf } from '../db/shares.ts';
import { COUNTS_MODEL } from '../analytics/count.ts';

/** Fewer calls than this say nothing about how long a call takes. */
const TIMED_MIN = 20;
/** What a number has behind it, for one and for many. */
const CALLS = ['call', 'calls'] as const;
const RUNS = ['run', 'runs'] as const;
const PASSES = ['pass', 'passes'] as const;
const DAYS = ['day', 'days'] as const;
const STATEMENTS = ['statement', 'statements'] as const;
const ROWS = ['row, live or dead', 'rows, live and dead'] as const;
const FAILING = { share: 0.05, calls: 50, runs: 20 };
const REFUSED = { share: 0.5, calls: 10_000 };
const LOUD = { share: 0.5, calls: 10_000 };
const HEAVY = { toolChars: 50_000, routeBytes: 512 * 1024, calls: 50 };
const BACKLOG = { due: 100, ms: 300_000 };
const HOLDS_SLOT_MS = 30 * 60_000;
const THROTTLED = 50;
const STALL = { p99: 5_000, max: 60_000 };
const MEMORY = { share: 0.85, growth: 0.3, days: 5 };
const SURGE = { times: 10, events: 10_000 };
const GREW = 0.2;
/** Work under no name may take this share of the database's time: past it, something has no name and should. */
const UNNAMED_SHARE = 0.02;
/** A table smaller than this has no dead-row share worth a look. */
const TABLE_MIN = 1_000;
/** A pool that sent fewer statements than this is idle: nothing waits on it. */
const POOL_MIN = 100;
/** A read model this far behind the feed shows pages what was true before the change a person just made. */
const MODEL_LAG_MS = 30_000;
/** Changes off the feed the kept facts have not read: a pass reads 2,000 at a time, four times a second. */
const FACTS_WAITING = 10_000;
/** How the pool of work with no name is called, beside the areas. */
const NO_NAME = 'no name';

type View = Omit<LoadView, 'checks'>;

/** What is used of a budget now: the hour now running, what a space holds, or the window's number for a kind that only warns. */
export function usedNow(v: View, kind: BudgetKind, name: string): number | null {
  const every = name === EVERY;
  if (kind === 'items') {
    const spaces = v.census?.spaces ?? [];
    return every ? Math.max(0, ...spaces.map((s) => s.items)) : (spaces.find((s) => s.slug === name || s.id === name)?.items ?? null);
  }
  if (kind === 'calls' || kind === 'changes') {
    const use = v.use[kind];
    return every ? Math.max(0, ...Object.entries(use).filter(([n]) => kind !== 'calls' || !isPerson(n)).map(([, u]) => u.now)) : (use[name]?.now ?? 0);
  }
  if (kind === 'p99') {
    const timed = [...v.routes, ...v.tools].filter((t) => t.calls >= TIMED_MIN && t.p99 !== null);
    return every ? Math.max(0, ...timed.map((t) => t.p99 ?? 0)) : (timed.find((t) => t.name === name)?.p99 ?? null);
  }
  const dbMs = v.split.reduce((s, x) => s + x.parts.db, 0);
  const of = (s: View['split'][number]): number => (kind === 'statements' ? (s.count ? s.statements / s.count : 0) : dbMs ? (s.parts.db / dbMs) * 100 : 0);
  const named = v.split.filter((s) => s.work !== BACKGROUND);
  return every ? Math.max(0, ...named.map(of)) : ((s) => (s ? of(s) : null))(named.find((s) => s.work === name || s.work === `tool:${name}` || s.work === `job:${name}`));
}

export function checksOf(v: View, h: History): Check[] {
  const out: Check[] = [];
  const splits = new Map(v.split.map((s) => [s.work, s]));
  const dbMs = v.split.reduce((s, x) => s + x.parts.db, 0);
  const days = v.hours / 24;
  const add = (family: Check['family'], name: string, about: Parameters<typeof check>[2], specs: readonly MeasureSpec[]): void => void out.push(check(family, name, about, specs, said));
  const set = (kind: BudgetKind, name: string) => {
    const held = budgetFor(v.budgets, kind, name);
    return held ? { kind, name, held } : undefined;
  };
  const at = (b: ReturnType<typeof set>): number | undefined => b?.held.warn ?? b?.held.limit;
  const held = (kind: BudgetKind, title: string, seen: string): (() => Advice) => () => ({ title, seen, why: BUDGET_ADVICE[kind].why, fixes: BUDGET_ADVICE[kind].fixes });

  const timed = (kind: string, name: string, f: 'p95' | 'p99', min = TIMED_MIN): Series => h.series(kind, name, (d) => (d.calls >= min ? d[f] : null));
  const rate = (kind: string, name: string, top: DayField, min: number): Series => h.series(kind, name, (d) => (d.calls >= min ? d[top] / d.calls : null));
  const daily = (kind: string, name: string): Series => h.series(kind, name, (d) => d.calls);

  const stms = (n: number): string => `${count(n)} ${count(n) === '1' ? 'statement' : 'statements'}`;
  /** The two numbers every kind of work has in the database: statements for each piece of it, and its share of all database time. */
  const inDb = (work: string, budgetName: string, each: string): MeasureSpec[] => {
    const s = splits.get(work);
    const stm = set('statements', budgetName);
    const shr = set('share', budgetName);
    const share = dbMs ? (s?.parts.db ?? 0) / dbMs : null;
    const per = s?.count ? s.statements / s.count : null;
    return [
      {
        label: 'Share of database time', unit: 'percent', value: share, budget: shr ? shr.held.warn! / 100 : undefined, set: shr,
        series: h.each((i) => (h.dbMs[i] ? (h.at('part', `${work}\tdb`, i)?.ms ?? 0) / h.dbMs[i]! : null)),
        say: held('share', 'Takes much of the database', `${work} took ${said(share ?? 0, 'percent')} of all database time, ${took(s?.parts.db ?? 0)}${per ? `, in ${stms(per)} ${each}` : ''}.`),
      },
      {
        label: `Statements ${each}`, unit: 'count', value: per, budget: at(stm), set: stm,
        series: h.each((i) => {
          const own = h.at('part', `${work}\town`, i);
          return own?.calls ? (h.at('part', `${work}\tdb`, i)?.calls ?? 0) / own.calls : null;
        }),
        say: held('statements', 'Many statements', `${work} sends ${stms(per ?? 0)} ${each}.${splitSaid(s)}`),
      },
    ];
  };
  const failed = (t: Timed, kind: string, min: number, why: string, fixes: readonly string[], title = 'Fails often', noun: readonly [string, string] = CALLS): MeasureSpec => ({
    label: 'Failed', unit: 'percent', value: t.calls ? t.errors / t.calls : null, budget: FAILING.share, needs: { have: t.calls, of: min, noun: noun }, series: rate(kind, t.name, 'errors', min),
    say: () => ({ title, seen: `${count(t.errors)} of ${count(t.calls)} calls to ${t.name} failed.`, why, fixes }),
  });
  const slow = (t: Timed, work: string, title: string): (() => Advice) => () => ({
    title,
    seen: `${t.name} answered ${count(t.calls)} times: half within ${took(t.p50 ?? 0)}, 99 in 100 within ${took(t.p99 ?? 0)}, the slowest in ${took(t.max)}.${splitSaid(splits.get(work))}`,
    why: BUDGET_ADVICE.p99.why,
    fixes: BUDGET_ADVICE.p99.fixes,
  });
  const answers = (t: Timed, kind: 'route' | 'tool', work: string): MeasureSpec => {
    const b = set('p99', t.name);
    return { label: 'p99', unit: 'ms', value: t.p99, budget: at(b) ?? P99_MS, set: b, needs: { have: t.calls, of: TIMED_MIN, noun: CALLS }, series: timed(kind, t.name, 'p99'), say: slow(t, work, kind === 'tool' ? 'Slow agent tool' : 'Slow answers') };
  };

  for (const t of v.routes) {
    const [share, statements] = inDb(t.name, t.name, 'a call');
    add('routes', t.name, { calls: t.calls, ms: t.ms, work: t.name }, [
      answers(t, 'route', t.name),
      statements!,
      failed(t, 'route', FAILING.calls, 'A person who gets an error asks again, and may not come back.', ['Read the hub log for request.failed lines on this route.'], 'Server errors'),
      {
        label: 'Refused or not found', unit: 'percent', value: t.calls ? t.extra / t.calls : null, budget: REFUSED.share, matters: { have: t.calls, of: REFUSED.calls, noun: CALLS },
        say: () => ({ title: 'Mostly refused or not found', seen: `${count(t.extra)} of ${count(t.calls)} calls to ${t.name} were answered 4xx.`, why: 'A call answered "not found" still costs a sign-in check, a database read, and a slot on a web pod.', fixes: ['When a client asks whether something exists before it sends it, have it send and let the hub skip what it holds.', 'Find the caller under Callers and ask its owner.'] }),
      },
      {
        label: 'Sent each', unit: 'bytes', value: t.calls ? t.bytes / t.calls : null, budget: HEAVY.routeBytes, needs: { have: t.calls, of: HEAVY.calls, noun: CALLS }, series: rate('route', t.name, 'bytes', HEAVY.calls),
        say: () => ({ title: 'Heavy answers', seen: `${t.name} answered ${bytes(t.bytes / t.calls)} a call on average.`, why: 'A big answer costs the hub time to read, shape, and send.', fixes: ['Page the answer, or send what changed.'] }),
      },
      share!,
    ]);
  }
  for (const t of v.tools) {
    const work = `tool:${t.name}`;
    const [share, statements] = inDb(work, t.name, 'a call');
    add('tools', t.name, { calls: t.calls, ms: t.ms, work }, [
      answers(t, 'tool', work),
      {
        label: 'Answer each', unit: 'chars', value: t.calls ? t.bytes / t.calls : null, budget: HEAVY.toolChars, needs: { have: t.calls, of: HEAVY.calls, noun: CALLS }, series: rate('tool', t.name, 'bytes', HEAVY.calls),
        say: () => ({ title: 'Heavy answers to agents', seen: `${t.name} answered ${count(t.bytes / t.calls)} characters a call on average.`, why: 'An agent pays for every character it reads, on every turn after.', fixes: ['Answer the part asked for and name the call that reads more (VAN-0002).'] }),
      },
      failed(t, 'tool', FAILING.calls, 'An agent that is refused tries again, often with a bigger ask, and pays for both.', ["Read the hub log for the tool's refusals; a refusal that teaches names its guide topic.", "If agents ask for something the tool cannot do, say so in the tool's guide topic."], 'Agent tool fails often'),
      statements!,
      share!,
    ]);
  }
  for (const r of v.refusals)
    add('refusals', `${r.tool}: ${r.reason}`, { calls: r.calls }, [
      { label: 'Refused a day', unit: 'count', value: r.calls / days, series: daily('refusal', `${r.tool}\t${r.reason}`), say: () => ({ title: 'Refused more than usual', seen: `${r.tool} refused ${count(r.calls)} calls for this reason, of ${count(r.toolCalls)} calls to it.`, why: 'An agent that is refused tries again, and pays for both calls.', fixes: ["Read the reason: if agents ask for something the tool cannot do, say so in the tool's guide topic."] }) },
      { label: 'Of its calls', unit: 'percent', value: r.toolCalls ? r.calls / r.toolCalls : null },
    ]);

  const totalCalls = v.callers.reduce((s, c) => s + c.calls, 0);
  for (const c of v.callers) {
    const person = isPerson(c.id);
    const b = person ? undefined : set('calls', c.id);
    const peak = v.use.calls[c.id]?.peak ?? 0;
    add('callers', c.id, { label: c.label, calls: c.calls, ms: c.ms }, [
      { label: 'Calls in its fullest hour', unit: 'count', value: peak, budget: at(b), set: b, say: held('calls', 'Calls in an hour', `${c.label} made ${count(peak)} calls in its fullest hour.`) },
      {
        label: 'Share of all calls', unit: 'percent', value: totalCalls ? c.calls / totalCalls : null, budget: person ? undefined : LOUD.share, matters: { have: c.calls, of: LOUD.calls, noun: CALLS },
        say: () => ({ title: 'Most of all traffic', seen: `${c.label} made ${count(c.calls)} of ${count(totalCalls)} calls${c.routes[0] ? `, most of them ${c.routes[0].route} (${count(c.routes[0].calls)})` : ''}.`, why: 'Every call takes a database connection and a slot on a web pod, so one loud caller is what everyone else waits behind.', fixes: ['Ask for many things in one call where the API takes a batch.', 'Give it a budget on calls, so it is told to slow down before others feel it.'] }),
      },
      { label: 'Calls a day', unit: 'count', value: c.calls / days, series: daily('caller', c.id), say: () => ({ title: 'Calls more than usual', seen: `${c.label} made ${count(c.calls / days)} calls a day${c.routes[0] ? `, most of them ${c.routes[0].route}` : ''}.`, why: 'Every call takes a database connection and a slot on a web pod.', fixes: ['Find what changed for this caller: a new client, a shorter poll, or a loop that asks again.'] }) },
    ]);
  }

  for (const j of v.jobs) {
    const work = `job:${j.name}`;
    const running = Math.max(0, ...v.running.filter((r) => r.kind === j.name).map((r) => r.seconds * 1000));
    const longest = Math.max(j.max, running);
    const waiting = (): Advice => ({ title: 'Jobs waiting', seen: `${count(j.due)} ${j.name} jobs are due and not taken; the oldest has waited ${took((j.oldestDue ?? 0) * 1000)}.`, why: `What these jobs do (pictures, search, mirrors) is behind until the queue drains. The worker runs ${v.settings.workerSlots} at a time.`, fixes: ['See which jobs hold a slot now, in this fold.', 'Run more worker slots (WORKER_CONCURRENCY) or another worker pod.'] });
    add('jobs', j.name, { calls: j.calls, ms: j.ms, work }, [
      { label: 'p95', unit: 'ms', value: j.p95, needs: { have: j.calls, of: 5, noun: RUNS }, series: timed('job', j.name, 'p95', 5), say: () => ({ title: 'Runs longer than usual', seen: `${j.name} ran ${count(j.calls)} times; 95 in 100 finish within ${took(j.p95 ?? 0)}.${splitSaid(splits.get(work))}`, why: `A worker runs ${v.settings.workerSlots} jobs at a time, so a job that runs longer leaves the rest to wait.`, fixes: ['If it waits on a throttled service, see Calls out.'] }) },
      { label: 'Wait p95', unit: 'ms', value: j.wait.p95, series: timed('wait', j.name, 'p95', 5), say: () => ({ title: 'Waits longer than usual', seen: `${j.name} waits ${took(j.wait.p95 ?? 0)} in the queue before it starts, 95 times in 100.`, why: 'What the job does is late by as long as it waits.', fixes: ['See which jobs hold a slot now, in this fold.', 'Run more worker slots (WORKER_CONCURRENCY) or another worker pod.'] }) },
      { label: 'Due now', unit: 'count', value: j.due, budget: BACKLOG.due, say: waiting },
      { label: 'Oldest due', unit: 'ms', value: j.oldestDue === null ? null : j.oldestDue * 1000, budget: BACKLOG.ms, say: waiting },
      { ...failed(j, 'job', FAILING.runs, 'A failed job runs again, so it costs twice, and what it does is late.', ['Read the failed jobs on the Jobs page for their error.'], 'Jobs fail often', RUNS), say: () => ({ title: 'Jobs fail often', seen: `${count(j.errors)} of ${count(j.calls)} ${j.name} runs failed; ${count(j.extra)} runs were retries.`, why: 'A failed job runs again, so it costs twice, and what it does is late.', fixes: ['Read the failed jobs on the Jobs page for their error.'] }) },
      { label: 'Leases lost', unit: 'count', value: j.lost + j.reclaimed, budget: 1, say: () => ({ title: 'Leases lost', seen: `${j.name}: ${count(j.lost)} leases lost and ${count(j.reclaimed)} jobs taken back from a worker that went quiet.`, why: 'A job taken back runs again from the start: the work before is lost, and two workers may run it at once.', fixes: ['A worker that stops answering is usually out of CPU or memory, or restarted: see Processes.', 'Raise JOB_LEASE_SECONDS if jobs hold the event loop for long stretches.'] }) },
      { label: 'Longest', unit: 'ms', value: longest, budget: HOLDS_SLOT_MS, say: () => ({ title: running >= j.max ? 'Running for long now' : 'Holds a worker slot for long', seen: `One ${j.name} job ${running >= j.max ? 'has run' : 'ran'} ${took(longest)}; 95 in 100 finish within ${took(j.p95 ?? 0)}.${splitSaid(splits.get(work))}`, why: `A worker runs ${v.settings.workerSlots} jobs at a time; a job that runs for hours leaves the rest to share fewer.`, fixes: ['Split the work into jobs that each do a part and queue the next.', 'If it waits on a throttled service, see Calls out.'] }) },
      ...inDb(work, j.name, 'a run'),
    ]);
  }

  for (const l of v.loops) {
    const [share, statements] = inDb(l.name, l.name, 'a pass');
    add(l.name.startsWith('listen:') ? 'listeners' : 'loops', l.name, { calls: l.calls, ms: l.ms, work: l.name }, [
      share!,
      statements!,
      { label: 'Pass p99', unit: 'ms', value: l.p99, needs: { have: l.calls, of: TIMED_MIN, noun: PASSES }, series: timed('loop', l.name, 'p99'), say: () => ({ title: 'Passes take longer than usual', seen: `${l.name} ran ${count(l.calls)} passes; 99 in 100 within ${took(l.p99 ?? 0)}.${splitSaid(splits.get(l.name))}`, why: 'A pass that takes longer holds a database connection longer, and what it keeps up is later.', fixes: ['Open its block under Where the time goes for its statements.'] }) },
      failed(l, 'loop', FAILING.runs, 'A pass that fails does its work again on the next one, and what it keeps up is late.', ['Read the hub log for this pass by its name.'], 'Passes fail often', PASSES),
    ]);
  }
  for (const m of v.models ?? []) {
    const behind = (): Advice => ({ title: 'Behind the feed', seen: `${m.model} has not read ${count(m.behind)} changes yet; the oldest has waited ${took(m.seconds * 1000)}.`, why: 'A page that reads it shows what was true before those changes, or waits for it to catch up.', fixes: m.model === COUNTS_MODEL ? ['See the work counts pass under Loops for how long a pass takes.', 'Read the hub log for counts.pass.failed.'] : [`See the fold ${m.model} pass under Loops for how long a pass takes.`, 'Read the hub log for model.fold.failed.'] });
    add('loops', `model:${m.model}`, { kind: 'model', label: `Read model ${m.model}` }, [
      { label: 'Behind the feed', unit: 'ms', value: m.seconds * 1000, budget: MODEL_LAG_MS, say: behind },
      { label: 'Changes off the feed waiting', unit: 'count', value: m.waiting, budget: FACTS_WAITING, say: () => ({ title: 'Changes off the feed waiting', seen: `${count(m.waiting ?? 0)} changes to records, runs, kinds, spaces, or access, or claims and start days that came due, wait for ${m.model} to read them.`, why: 'Until it reads them, a page shows an item as ready, held, or under a scope it no longer is.', fixes: ['See the facts pass under Loops for how long a pass takes.', 'Read the hub log for facts.pass.failed.'] }) },
    ]);
  }
  const none = splits.get(BACKGROUND);
  add('loops', NO_NAME, { ms: none?.ms ?? 0, work: BACKGROUND }, [
    {
      label: 'Share of database time', unit: 'percent', value: dbMs ? (none?.parts.db ?? 0) / dbMs : 0, budget: UNNAMED_SHARE,
      series: h.each((i) => (h.dbMs[i] ? (h.at('part', `${BACKGROUND}\tdb`, i)?.ms ?? 0) / h.dbMs[i]! : null)),
      say: () => ({ title: 'Database time under no name', seen: `${said(dbMs ? (none?.parts.db ?? 0) / dbMs : 0, 'percent')} of all database time, ${took(none?.parts.db ?? 0)} in ${stms(none?.statements ?? 0)}, ran outside any request, job, loop, or listener.`, why: 'Time under no name cannot be held to a budget or traced to its cause.', fixes: ['Open the block with no name under Where the time goes: its statements say which code sent them.', 'Give that code a name of its own (ctx.load.loop).'] }),
    },
  ]);

  for (const o of v.outbound)
    add('outbound', o.name, { calls: o.calls, ms: o.ms }, [
      { label: 'p95', unit: 'ms', value: o.p95, needs: { have: o.calls, of: TIMED_MIN, noun: CALLS }, series: timed('outbound', o.name, 'p95'), say: () => ({ title: 'Answers slower than usual', seen: `${o.name} answered ${count(o.calls)} calls, 95 in 100 within ${took(o.p95 ?? 0)}.`, why: 'A request or a job that waits on a call out holds its slot the whole time.', fixes: ["Look at the service's own latency at these times."] }) },
      { label: 'Throttled', unit: 'count', value: o.extra, budget: THROTTLED, say: () => ({ title: 'Throttled', seen: `${o.name} answered "too many requests" ${count(o.extra)} times of ${count(o.calls)} calls.`, why: 'Each throttled call is tried again later, and the job that made it holds its slot while it waits.', fixes: ['Send in bigger batches, less often.', 'Ask the service for a higher rate.'] }) },
      { label: 'Failed', unit: 'percent', value: o.calls ? o.errors / o.calls : null, needs: { have: o.calls, of: TIMED_MIN, noun: CALLS }, series: rate('outbound', o.name, 'errors', TIMED_MIN) },
    ]);
  for (const f of v.files) {
    const stalls = (): Advice => ({ title: 'File store stalls', seen: `A file store ${f.name} took ${took(f.max)}; 99 in 100 within ${took(f.p99 ?? 0)}, over ${count(f.calls)} calls.`, why: 'A request that waits on the file store holds its web slot and its database connection the whole time.', fixes: ["Look at the file store's own latency and throttling at the times of the slowest calls.", 'A network share stalls under many small operations at once: fewer, bigger writes help.'] });
    add('files', f.name, { calls: f.calls, ms: f.ms }, [
      { label: 'p99', unit: 'ms', value: f.p99, budget: STALL.p99, series: timed('files', f.name, 'p99'), say: stalls },
      { label: 'Slowest', unit: 'ms', value: f.max, budget: STALL.max, say: stalls },
      { label: 'Failed', unit: 'percent', value: f.calls ? f.errors / f.calls : null, needs: { have: f.calls, of: TIMED_MIN, noun: CALLS }, series: rate('files', f.name, 'errors', TIMED_MIN) },
    ]);
  }
  for (const w of v.writes) {
    const b = set('changes', w.source);
    const peak = v.use.changes[w.source]?.peak ?? 0;
    add('writes', w.source, { label: w.label, calls: w.events }, [
      { label: 'Events in its fullest hour', unit: 'count', value: peak, budget: at(b), set: b, say: held('changes', 'Item events in an hour', `${w.label} wrote ${count(peak)} item events in its fullest hour.`) },
      { label: 'Events a day', unit: 'count', value: w.events / days, series: daily('write', w.source), say: () => ({ title: 'Writes more than usual', seen: `${w.label} wrote ${count(w.events / days)} item events a day.`, why: BUDGET_ADVICE.changes.why, fixes: BUDGET_ADVICE.changes.fixes }) },
    ]);
  }

  for (const p of v.processes)
    add('processes', `${p.role} ${p.instance}`, { calls: p.samples }, [
      { label: 'Memory of its limit', unit: 'percent', value: p.limit ? p.peakRss / p.limit : null, budget: MEMORY.share, say: () => ({ title: 'Memory near its limit', seen: `${p.role} ${p.instance} used up to ${bytes(p.peakRss)} of its ${bytes(p.limit ?? 0)} limit.`, why: 'Past its limit the process is killed and starts again, and what it was doing is lost.', fixes: ["Raise the pod's memory request and limit to what it uses, so the node keeps room for it.", 'If it grows day by day, see its memory by day in this fold.'] }) },
      { label: 'CPU of a core', unit: 'percent', value: p.samples ? p.cpuMs / (p.samples * 60_000) : null },
      { label: 'Memory, most', unit: 'bytes', value: p.peakRss },
    ]);
  for (const [role, list] of Object.entries(v.memoryByDay)) {
    const first = list[0];
    const last = list[list.length - 1];
    if (!first || !last || !first.peak) continue;
    add('processes', `${role} memory by day`, { kind: 'memory' }, [
      { label: 'Growth', unit: 'percent', value: last.peak / first.peak - 1, budget: MEMORY.growth, needs: { have: list.length, of: MEMORY.days, noun: DAYS }, series: list.slice(-8, -1).map((d) => d.peak / first.peak - 1), say: () => ({ title: 'Memory grows day by day', seen: `The most memory a ${role} used in a day went from ${bytes(first.peak)} on ${first.day} to ${bytes(last.peak)} on ${last.day}.`, why: 'Memory that grows across restarts is work that grows with the data, or something kept that is never let go.', fixes: ['Compare it with the growth of what the hub holds, under Data.'] }) },
    ]);
  }

  const pools = new Map(v.pool.map((p) => [p.area, p]));
  const stops = new Map((v.stopped ?? []).map((s) => [s.area, s]));
  for (const area of [...AREAS, 'none']) {
    const p = pools.get(area);
    const s = stops.get(area);
    const each = p?.statements ? p.ms / p.statements : 0;
    const kind = kindOf(area === 'none' ? undefined : (area as Area));
    const { web, worker } = v.settings.shares;
    const held =
      kind === 'background'
        ? `Background work holds at most ${web.ceilings.background} of each web process's ${web.max} connections, and a worker's ${worker.max}`
        : `Each web process keeps ${web.floors[kind]} of its ${web.max} connections for this kind of work, and it borrows free ones up to ${web.ceilings[kind]}`;
    add('connections', `pool: ${area === 'none' ? NO_NAME : area}`, { calls: p?.statements ?? 0, ms: p?.ms ?? 0 }, [
      { label: 'Wait a statement', unit: 'ms', value: each, matters: { have: p?.statements ?? 0, of: POOL_MIN, noun: STATEMENTS }, series: h.series('pool', area, (d) => (d.calls >= POOL_MIN ? d.ms / d.calls : null)), say: () => ({ title: 'Waits for a connection', seen: `Statements of this kind of work waited ${took(each)} each for a free database connection, ${took(p?.ms ?? 0)} in all; ${count(p?.waited ?? 0)} of ${count(p?.statements ?? 0)} waited.`, why: `${held}: what waits here waits behind its own kind, or behind what the others borrowed.`, fixes: ['See which block is widest under Where the time goes at the same hour.', 'A wait that comes with a wide loop or job is that work holding the connections.'] }) },
      { label: 'Statements that waited', unit: 'percent', value: p?.statements ? p.waited / p.statements : 0, matters: { have: p?.statements ?? 0, of: POOL_MIN, noun: STATEMENTS }, series: h.series('pool', area, (d) => (d.calls >= POOL_MIN ? d.extra / d.calls : null)) },
      { label: 'Stopped at their limit', unit: 'count', value: s?.stopped ?? 0, budget: 1, series: daily('stopped', area), say: () => ({ title: 'Statements ran past their limit', seen: `The database stopped ${stms(s?.stopped ?? 0)} of this kind of work at ${v.settings.statementMs?.[area] ? took(v.settings.statementMs[area]) : 'its limit'}.`, why: 'A statement that runs that long is work nobody waits for any more, and it held a connection and the database the whole time.', fixes: ['See the slowest calls in this window for the statement that ran long.', 'Make it fast, or raise this kind of work\'s limit in DB_STATEMENT_LIMITS if it must run that long.'] }) },
      { label: 'Waits refused', unit: 'count', value: s?.refused ?? 0, budget: 1, series: h.series('stopped', area, (d) => d.extra), say: () => ({ title: 'Told to try again', seen: `${count(s?.refused ?? 0)} times this kind of work waited past its limit for a free connection and was told to try again.`, why: `${held}, and work that holds them long makes the rest wait.`, fixes: ['See which block is widest under Where the time goes at the same hour.', "Raise this kind of work's wait in DB_WAIT_LIMITS only once nothing holds the connections long."] }) },
    ]);
  }

  const c = v.census;
  if (c) {
    add('database', 'database', { kind: 'whole' }, [
      { label: 'Growth in a week', unit: 'percent', value: c.databaseWeekAgo ? c.database / c.databaseWeekAgo - 1 : null, budget: GREW, say: () => ({ title: 'Database grew fast', seen: `The database went from ${bytes(c.databaseWeekAgo ?? 0)} to ${bytes(c.database)} in a week${c.tables[0] ? `; ${c.tables[0].name} is the largest table at ${bytes(c.tables[0].bytes)}` : ''}.`, why: "A bigger database reads more from disk, and the disk's operations a second are shared.", fixes: ['See Data for the spaces and sources that grew.', 'See Cleanup for what could be let go.'] }) },
      { label: 'Size', unit: 'bytes', value: c.database },
    ]);
    for (const t of c.tables) {
      const all = t.rows + t.dead;
      add('database', `table: ${t.name}`, { calls: t.rows, ms: t.bytes / 1e6 }, [
        { label: 'Dead rows', unit: 'percent', value: all ? t.dead / all : 0, matters: { have: all, of: TABLE_MIN, noun: ROWS }, series: h.deadRows(t.name), say: () => ({ title: 'Dead rows pile up', seen: `${count(t.dead)} of the ${count(all)} rows of ${t.name} are dead: cleanup has not kept up with writes.`, why: 'A read walks past every dead row, and the table and its indexes grow by them.', fixes: ['Look for a long transaction that keeps cleanup from its rows.', 'Have autovacuum run on this table sooner (a lower scale factor).'] }) },
        { label: 'Size', unit: 'bytes', value: t.bytes },
        { label: 'Rows', unit: 'count', value: t.rows },
      ]);
    }
    for (const s of c.spaces) {
      const b = set('items', s.slug);
      add('data', s.slug, { label: s.name, calls: s.items }, [
        { label: 'Items', unit: 'count', value: s.items, budget: at(b), set: b, say: held('items', 'Items held', `${s.name} holds ${count(s.items)} items.`) },
        { label: 'Events in a week', unit: 'count', value: s.weekAgo ? s.events - s.weekAgo.events : null },
      ]);
    }
    const perDay = c.eventsPerDay;
    const today = perDay[perDay.length - 1];
    if (today) {
      const before = perDay.slice(0, -1).map((d) => d.count);
      const median = [...before].sort((a, b) => a - b)[Math.floor(before.length / 2)] ?? 0;
      add('data', 'item events a day', { kind: 'day' }, [
        { label: 'Events that day', unit: 'count', value: today.count, budget: median ? Math.max(SURGE.events, median * SURGE.times) : undefined, series: before, say: () => ({ title: 'A day wrote many events', seen: `${today.day} wrote ${count(today.count)} item events; a usual day writes ${count(median)}.`, why: 'Every event is kept for good and read again whenever its item is folded, so one import day grows the database for good.', fixes: ['Give mirrors a budget on item events, so a large import is spread over hours.'] }) },
      ]);
    }
    for (const l of c.cleanup) add('cleanup', l.what, { calls: l.count }, [{ label: 'How many', unit: 'count', value: l.count }, { label: 'Would free', unit: 'bytes', value: l.bytes }]);
  }

  // A budget is a box of its own: that it is set and counted. Whether its name is past it is that name's own check.
  for (const kind of BUDGET_KINDS)
    for (const [name, b] of Object.entries(v.budgets[kind])) {
      const used = usedNow(v, kind, name);
      const scale = kind === 'share' ? 100 : 1;
      add('budgets', `${kind}: ${name === EVERY ? 'every one' : name}`, {}, [{ label: 'Used', unit: kind === 'p99' ? 'ms' : kind === 'share' ? 'percent' : 'count', value: used === null ? null : used / scale, budget: (b.warn ?? b.limit ?? 0) / scale, set: { kind, name, held: b }, elsewhere: true }]);
    }
  return out;
}
