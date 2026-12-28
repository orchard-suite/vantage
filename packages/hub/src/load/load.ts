/**
 * The hub's load (VAN-3107): the ledger and the budgets, and how a request,
 * an agent tool call, a job, a loop's pass, a file call, and an outbound
 * call are counted when they end. Middleware, the agent door, the worker,
 * each loop, and the measured seams each call one method here; nothing else
 * notes work. Each timing goes to the hourly ledger and, by the minute, to
 * the metrics (VAN-6005).
 */
import type { Holding } from '../shared/held.ts';
import { Loader } from './loader.ts';
import { reasonOf } from './refusals.ts';
import type { Db } from '../db/db.ts';
import { givenUp } from '../db/lanes.ts';
import type { Logger } from '../log.ts';
import { createLoadMetrics, type LoadMetrics } from '../metrics.ts';
import { Budgets } from './budgets.ts';
import { Ledger, type SlowStatement } from './ledger.ts';
import { currentWork, newWork, PARTS, sourceOf, within, type Area, type Part, type PartSink, type Work } from './work.ts';

/** The work a part's time is counted under when no request, tool call, job, or loop is running. */
export const BACKGROUND = 'background';
/** The area a stack of work with no name is kept under. */
export const NO_AREA = 'none';
/** How much of a work's name and of a detail a stack keeps, so its whole name fits the ledger's. */
export const STACK_WORK = 120;
const STACK_DETAIL = 48;
/** The most listener channels counted by name; past it they count as one. */
const CHANNELS_MAX = 40;

/** Routes that wait on purpose (a long poll) or only say the pod is up: counted as calls, never as the hub's time. */
const IDLE = [/^GET \/(healthz|readyz)$/, /\/connector-pool\/lease$/];

/** Who asks before authentication names them. */
const ANONYMOUS = 'anonymous';

/** Check-ins: an agent's session hooks and a viewer's presence, small calls sent all day, taken in apart from the pages beside them. */
const CHECK_INS = /^\/api\/v1\/session\/[a-z]+$|\/api\/presence$/;

/** What kind of work a request is, from its path and who asked. */
export function areaOf(name: string, path: string, caller: string): Area {
  if (IDLE.some((r) => r.test(name))) return 'idle';
  if (CHECK_INS.test(path)) return 'in';
  if (path === '/mcp' || caller.startsWith('agent:') || caller.startsWith('agent-of:')) return 'agents';
  if (caller.startsWith('client:') || caller.startsWith('pool:') || caller.startsWith('module:')) return 'in';
  return 'people';
}

export interface RequestEnd {
  readonly method: string;
  readonly route: string;
  readonly path: string;
  readonly status: number;
  readonly ms: number;
  readonly bytes: number;
}

export interface ToolEnd {
  readonly tool: string;
  readonly ms: number;
  readonly error: boolean;
  readonly chars: number;
  /** A refused call's first line, which says why. */
  readonly refusal?: string;
}

export interface JobEnd {
  readonly kind: string;
  readonly ms: number;
  /** From when the job was due until a worker took it. */
  readonly waitMs: number;
  readonly failed: boolean;
  readonly retry: boolean;
}

export interface FileEnd {
  readonly operation: string;
  readonly ms: number;
  readonly bytes: number;
  readonly failed: boolean;
}

export interface OutboundEnd {
  readonly host: string;
  readonly ms: number;
  /** The answer's status; none when the call threw. */
  readonly status?: number;
}

export class Load {
  readonly ledger: Ledger;
  readonly budgets: Budgets;
  private readonly metrics: LoadMetrics;
  private readonly channels = new Set<string>();
  /** The facts every request shares, as this process holds them (shared/held.ts). */
  readonly holding: Holding = new Map();

  /** `db` is the database as it is before it is measured, so storing the ledger is never counted in it. */
  constructor(
    db: Db,
    private readonly log: Logger,
    metrics: LoadMetrics = createLoadMetrics(),
    storeMs?: number,
  ) {
    this.ledger = new Ledger(db, log, storeMs);
    this.budgets = new Budgets(db, this.ledger, log);
    this.metrics = metrics;
  }

  /** One detail of one part, kept in the hour's stacks: a statement by its id, anything else by its own name. */
  private stack(area: string, work: string, p: Part | 'own', detail: string | undefined, add: { readonly calls: number; readonly ms: number; readonly rows: number }): void {
    const d = !detail ? '' : p === 'db' ? this.ledger.statement(detail) : detail.slice(0, STACK_DETAIL);
    this.ledger.note('stack', `${area}\t${work.length > STACK_WORK ? work.slice(0, STACK_WORK) : work}\t${p}\t${d}`, add);
  }

  /** Counts each part as it ends under one name: a loop's work, or work with no name. */
  private counted(area: string, name: string): PartSink {
    return (p, ms, rows, detail, waited) => {
      this.stack(area, name, p, detail, { calls: 1, ms, rows });
      // A step of the hub's own code is part of the pass's own time, counted when the pass ends.
      if (p === 'own') return;
      this.ledger.note('part', `${name}\t${p}`, { calls: 1, ms, rows });
      if (p === 'db') this.ledger.note('pool', area, { calls: 1, ms: waited, extra: waited ? 1 : 0 });
      if (!waited) return;
      this.ledger.note('part', `${name}\tpool`, { calls: 1, ms: waited });
      this.stack(area, name, 'pool', undefined, { calls: 1, ms: waited, rows: 0 });
    };
  }

  /** What the measured seams count a part under when no work is running: work with no name. */
  readonly unnamed: PartSink = this.counted(NO_AREA, BACKGROUND);

  /**
   * One pass of the hub's own work that no request, tool call, or job
   * holds: a timer's pass, a start-up pass, or a listener's handler
   * (`listen`). It is a piece of work of its own, so none of its time is
   * counted under no name, and each part counts as it ends, so what the
   * pass starts and does not wait for counts under its name too. Inside a
   * request or a job it only runs: that work holds it. Inside another
   * loop's pass it counts itself, and the outer pass leaves its time out.
   * `apart` is for work that outlives whoever starts it and waits on
   * purpose (a conversation's turn, a pass that asks a model): it is its
   * own work even inside a request, and its time is its parts' alone.
   * `serves` is for a pass that works for a caller waiting on it, such as
   * a stream's read on a notice: it takes that caller's connections
   * (db/shares.ts), never the hub's own, and its time is still a loop's.
   * `reads` is for a pass's one unit that reads as a request does, such as
   * one person's queue: the organization it reads. It asks for each thing
   * once, through a loader of its own, and answers the shared facts from
   * what the process holds under their numbers, so it is as fresh as a
   * request that starts when it does. A unit is short: a pass over many
   * gives each its own, so none reads what an earlier one kept.
   */
  async loop<T>(name: string, fn: () => Promise<T>, o: { readonly kind?: 'loop' | 'listen'; readonly apart?: boolean; readonly serves?: Area; readonly reads?: string } = {}): Promise<T> {
    const outer = currentWork();
    if (outer && !outer.live && !outer.ended && !o.apart) return fn();
    const work = newWork(`${o.kind ?? 'loop'}:${name}`, o.serves ?? 'loops', 'hub', 'hub', this.onWrite);
    work.live = this.counted('loops', work.name);
    if (o.reads) {
      work.org = o.reads;
      work.loader = new Loader();
      work.holding = this.holding;
    }
    const began = performance.now();
    let failed = false;
    try {
      return await within(work, fn);
    } catch (err) {
      failed = true;
      throw err;
    } finally {
      const ms = performance.now() - began;
      if (outer?.live && !outer.ended) outer.nested = (outer.nested ?? 0) + ms;
      this.endLoop(work, o.apart ? PARTS.reduce((s, p) => s + work.parts[p].ms, 0) : ms, failed, o.apart ?? false);
    }
  }

  /** A listener's handler as a loop's pass, named for its channel without the id it ends in. */
  heard(channel: string, handle: () => void | Promise<void>): void {
    let name = channel.replace(/^vantage_/, '').replace(/_[a-z0-9]*\d[a-z0-9_]*$/, '');
    if (!this.channels.has(name)) {
      if (this.channels.size >= CHANNELS_MAX) name = 'other';
      else this.channels.add(name);
    }
    void this.loop(name, async () => handle(), { kind: 'listen' }).catch((error: unknown) => this.log.error('load.listener.failed', { channel: name, error: error as Error }));
  }

  private endLoop(work: Work, ms: number, failed: boolean, apart: boolean): void {
    work.ended = true;
    // The pass's own time: what its parts, its steps aside, and the loops inside it did not take.
    const mine = Math.max(0, ms - (work.nested ?? 0));
    let steps = 0;
    for (const [key, d] of work.details ?? []) if (key.startsWith('own\t')) steps += d.ms;
    const own = apart ? 0 : ownOf(work, mine);
    this.ledger.note('loop', work.name, { calls: 1, ms: mine, time: mine, peak: mine, errors: failed ? 1 : 0 });
    this.ledger.note('area', 'loops', { calls: 1, ms: mine });
    this.ledger.note('part', `${work.name}\town`, { calls: 1, ms: own });
    this.ledger.note('round-trips', work.name, { calls: 1, rows: work.trips });
    this.stack('loops', work.name, 'own', undefined, { calls: 1, ms: Math.max(0, own - steps), rows: 0 });
    this.metrics.part.record(own / 1000, { area: 'loops', part: 'own' });
    this.ledger.slow({ at: new Date(), kind: 'loop', name: work.name, caller: 'hub', ms: mine, ...(failed ? { status: 500 } : {}), parts: this.split(work, mine), statements: busiest(work) });
  }

  /**
   * A request's work, before anyone knows who asked: authentication names
   * the caller (`ask`). A path that alone says the kind (a check-in, the
   * agents' door) gives it now, so reading who asks already waits and is
   * limited as that kind, never as a page (db/shares.ts).
   */
  request(at?: { readonly method: string; readonly path: string }): Work {
    const area = at ? areaOf(`${at.method} ${at.path}`, at.path, ANONYMOUS) : 'people';
    const work = newWork('request', area, ANONYMOUS, 'people', this.onWrite);
    work.loader = new Loader();
    work.holding = this.holding;
    return work;
  }

  /**
   * Names who asks once authentication knows, and holds them to their
   * budget on calls. With the request's method and path, the work takes its
   * kind now, so what it sends from here waits and is limited as that kind
   * (db/shares.ts); the route that answered names it again at the end.
   */
  ask(work: Work, caller: string, orgId: string | undefined, at?: { readonly method: string; readonly path: string }): void {
    work.caller = caller;
    work.source = sourceOf(caller);
    if (at) work.area = areaOf(`${at.method} ${at.path}`, at.path, caller);
    if (orgId) work.org = orgId;
    if (!orgId) return;
    try {
      this.budgets.hold(orgId, 'calls', caller);
    } catch (err) {
      this.ledger.note('caller', caller, { extra: 1 });
      throw err;
    }
  }

  job(kind: string, orgId: string, source: string): Work {
    const work = newWork(`job:${kind}`, 'jobs', 'hub', source, this.onWrite);
    work.org = orgId;
    return work;
  }

  /** An item event the work writes: held to the source's budget, and a new item to its workspace's, then counted. */
  private readonly onWrite = (work: Work, createdIn: string | undefined): void => {
    if (work.org) {
      this.budgets.hold(work.org, 'changes', work.source);
      if (createdIn) this.budgets.room(work.org, createdIn);
    }
    this.ledger.note('write', work.source, { calls: 1, extra: createdIn ? 1 : 0 });
  };

  /** An agent tool call inside a request: counted by tool, and the request's parts are the tool's. */
  tool(work: Work | undefined, t: ToolEnd): void {
    this.ledger.note('tool', t.tool, { calls: 1, ms: t.ms, time: t.ms, peak: t.ms, errors: t.error ? 1 : 0, bytes: t.chars });
    if (t.error) this.ledger.note('refusal', `${t.tool}\t${reasonOf(t.refusal ?? '')}`, { calls: 1 });
    this.metrics.tool.record(t.ms / 1000, { tool: t.tool, outcome: t.error ? 'error' : 'ok' });
    if (work) work.name = `tool:${t.tool}`;
  }

  endRequest(work: Work, r: RequestEnd): void {
    const route = `${r.method} ${r.route}`;
    const area = areaOf(route, r.path, work.caller);
    const tool = work.name.startsWith('tool:');
    if (!tool) work.name = route;
    work.area = area;
    const err = r.status >= 500 ? 1 : 0;
    this.metrics.request.record(r.ms / 1000, { 'http.route': r.route, 'http.request.method': r.method, 'http.response.status_code': r.status });
    // A wait on purpose is no one's time: an idle route counts its calls, never its milliseconds.
    const ms = area === 'idle' ? 0 : r.ms;
    // A caller sent to sign in, as a health probe of a page is, waited on no answer: timing it would make the page look fast.
    const sentAway = work.caller === ANONYMOUS && (r.status === 401 || (r.status >= 300 && r.status < 400));
    this.ledger.note('route', route, { calls: 1, ms, ...(sentAway ? {} : { time: ms, peak: ms }), bytes: r.bytes, errors: err, extra: r.status >= 400 && r.status < 500 ? 1 : 0 });
    this.ledger.note('caller', work.caller, { calls: 1, ms, bytes: r.bytes, errors: err });
    this.ledger.note('caller-route', `${work.caller}\t${route}`, { calls: 1, ms });
    if (area === 'idle') return;
    this.ledger.note('area', area, { calls: 1, ms: r.ms });
    this.parts(work, r.ms);
    this.ledger.slow({ at: new Date(), kind: tool ? 'tool' : 'route', name: tool ? work.name.slice(5) : route, caller: work.caller, ms: r.ms, status: r.status, parts: this.split(work, r.ms), statements: busiest(work) });
  }

  /**
   * A response whose size its headers do not say, counted as it is sent:
   * its bytes are added to its route and caller once the body ends.
   */
  sent(res: Response, work: Work, method: string, route: string): Response {
    if (!res.body || res.headers.has('content-length')) return res;
    let n = 0;
    const note = (): void => {
      this.ledger.note('route', `${method} ${route}`, { bytes: n });
      this.ledger.note('caller', work.caller, { bytes: n });
    };
    const counted = res.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, out) {
          n += chunk.byteLength;
          out.enqueue(chunk);
        },
        flush: note,
      }),
    );
    return new Response(counted, { status: res.status, statusText: res.statusText, headers: res.headers });
  }

  endJob(work: Work, j: JobEnd): void {
    this.ledger.note('job', j.kind, { calls: 1, ms: j.ms, time: j.ms, peak: j.ms, errors: j.failed ? 1 : 0, extra: j.retry ? 1 : 0 });
    this.ledger.note('wait', j.kind, { calls: 1, ms: j.waitMs, time: j.waitMs, peak: j.waitMs });
    this.metrics.job.record(j.ms / 1000, { task: j.kind, outcome: j.failed ? 'failed' : 'done' });
    this.metrics.jobWait.record(j.waitMs / 1000, { task: j.kind });
    this.ledger.note('area', 'jobs', { calls: 1, ms: j.ms });
    this.parts(work, j.ms);
    this.ledger.slow({ at: new Date(), kind: 'job', name: j.kind, caller: work.source, ms: j.ms, ...(j.failed ? { status: 500 } : {}), parts: this.split(work, j.ms), statements: busiest(work) });
  }

  /** A call to the file store, by its operation. */
  file(f: FileEnd): void {
    this.ledger.note('files', f.operation, { calls: 1, ms: f.ms, time: f.ms, peak: f.ms, bytes: f.bytes, errors: f.failed ? 1 : 0 });
    this.metrics.files.record(f.ms / 1000, { operation: f.operation, outcome: f.failed ? 'error' : 'ok' });
  }

  /** An outbound call, by host: a failure is a thrown call or a 5xx, and a 429 is counted as throttled. */
  outbound(o: OutboundEnd): void {
    const failed = o.status === undefined || o.status >= 500;
    const throttled = o.status === 429;
    this.ledger.note('outbound', o.host, { calls: 1, ms: o.ms, time: o.ms, peak: o.ms, errors: failed ? 1 : 0, extra: throttled ? 1 : 0 });
    this.metrics.outbound.record(o.ms / 1000, { 'server.address': o.host, outcome: failed ? 'error' : throttled ? 'throttled' : 'ok' });
  }

  /** A statement of the work running now the database layer gave up on (db/lanes.ts): stopped at its limit, or refused a connection. Each error counts once, however many layers it passes. */
  gaveUp(err: unknown): void {
    const why = givenUp(err);
    if (!why || this.givenUpSeen.has(err as object)) return;
    this.givenUpSeen.add(err as object);
    this.ledger.note('stopped', currentWork()?.area ?? NO_AREA, why === 'stopped' ? { calls: 1 } : { extra: 1 });
  }
  private readonly givenUpSeen = new WeakSet<object>();

  /** A job whose worker lost its lease, or a job taken back from a worker that went quiet. */
  lease(what: 'lost' | 'reclaimed', kind: string): void {
    this.ledger.note('lease', `${what}\t${kind}`, { calls: 1 });
  }

  /**
   * One request's own measurement, for the speed bench's trace (LOAD_TRACE):
   * its time, its trips, how many statements it sent, each part's time, and its statements, busiest first,
   * as the code sends them, each value a `$n` parameter.
   */
  trace(work: Work, ms: number): RequestTrace {
    const statements = [...(work.details ?? [])]
      .filter(([key]) => key.startsWith('db\t'))
      .sort((a, b) => b[1].ms - a[1].ms)
      .slice(0, TRACE_STATEMENTS)
      .map(([key, s]) => ({ sql: key.slice(3).replace(/\s+/g, ' ').trim().slice(0, SQL_MAX), calls: s.calls, ms: Math.round(s.ms * 10) / 10, rows: s.rows }));
    return { ms: Math.round(ms * 10) / 10, trips: work.trips, sent: work.parts.db.calls, parts: this.split(work, ms), statements };
  }

  /** Each part's time, which passes the whole where parts ran side by side, and the time none ran: the hub's own. */
  private split(work: Work, ms: number): Record<string, number> {
    const out: Record<string, number> = {};
    for (const p of PARTS) {
      const t = work.parts[p].ms;
      if (!t) continue;
      out[p] = Math.round(t);
    }
    out['own'] = Math.round(ownOf(work, ms));
    return out;
  }

  /** A request's or a job's parts once it ends, and each part's time down to its details. */
  private parts(work: Work, ms: number): void {
    work.ended = true;
    // What each part's details hold of it; the rest is kept under the part with no detail.
    const held = new Map<string, { calls: number; ms: number; rows: number }>();
    for (const [key, d] of work.details ?? []) {
      const tab = key.indexOf('\t');
      const p = key.slice(0, tab) as Part | 'own';
      this.stack(work.area, work.name, p, key.slice(tab + 1), d);
      const h = held.get(p) ?? { calls: 0, ms: 0, rows: 0 };
      h.calls += d.calls;
      h.ms += d.ms;
      h.rows += d.rows;
      held.set(p, h);
    }
    const rest = (p: Part | 'own', all: { readonly calls: number; readonly ms: number; readonly rows: number }): void => {
      const h = held.get(p);
      const left = { calls: Math.max(0, all.calls - (h?.calls ?? 0)), ms: Math.max(0, all.ms - (h?.ms ?? 0)), rows: Math.max(0, all.rows - (h?.rows ?? 0)) };
      if (left.calls || left.ms > 0.0005) this.stack(work.area, work.name, p, undefined, left);
    };
    for (const p of PARTS) {
      const s = work.parts[p];
      if (!s.calls) continue;
      this.ledger.note('part', `${work.name}\t${p}`, { calls: s.calls, ms: s.ms, rows: s.rows });
      this.metrics.part.record(s.ms / 1000, { area: work.area, part: p });
      rest(p, s);
    }
    this.ledger.note('round-trips', work.name, { calls: 1, rows: work.trips });
    const db = work.parts.db;
    if (db.calls) this.ledger.note('pool', work.area, { calls: db.calls, ms: work.parts.pool.ms, extra: work.parts.pool.calls });
    // One `own` per piece of work, so its calls count the work.
    const own = ownOf(work, ms);
    this.ledger.note('part', `${work.name}\town`, { calls: 1, ms: own });
    this.metrics.part.record(own / 1000, { area: work.area, part: 'own' });
    rest('own', { calls: 1, ms: own, rows: 0 });
  }
}

/** What none of a piece of work's parts were running for: the hub's own code. */
const ownOf = (work: Work, ms: number): number => Math.max(0, ms - work.waits.until(performance.now()));

/** How many of a slow piece of work's statements it keeps, and how much of each one's text. */
const BUSIEST = 5;
/** The statements one traced request names; the rest count in its parts. */
const TRACE_STATEMENTS = 15;
const SQL_MAX = 400;

/** A piece of work's statements that took longest, all their calls together: what a slow call is first read for. */
/** One request's own measurement, as the speed bench's trace reads it. */
export interface RequestTrace {
  readonly ms: number;
  readonly trips: number;
  /** Every statement it sent, named below or not. */
  readonly sent: number;
  readonly parts: Readonly<Record<string, number>>;
  readonly statements: readonly { readonly sql: string; readonly calls: number; readonly ms: number; readonly rows: number }[];
}

export function busiest(work: Work): SlowStatement[] {
  return [...(work.details ?? [])]
    .filter(([key]) => key.startsWith('db\t'))
    .sort((a, b) => b[1].ms - a[1].ms)
    .slice(0, BUSIEST)
    .map(([key, s]) => ({ sql: key.slice(3).replace(/\s+/g, ' ').trim().slice(0, SQL_MAX), calls: s.calls, ms: Math.round(s.ms) }));
}
