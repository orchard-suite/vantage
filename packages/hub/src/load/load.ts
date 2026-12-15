/**
 * The hub's load (VAN-3107): the ledger and the budgets, and how a request,
 * an agent tool call, a job, a file call, and an outbound call are counted
 * when they end. Middleware, the agent door, the worker, and the measured
 * seams each call one method here; nothing else notes work. Each timing goes
 * to the hourly ledger and, by the minute, to the metrics (VAN-6005).
 */
import { Loader } from './loader.ts';
import { reasonOf } from './refusals.ts';
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { createLoadMetrics, type LoadMetrics } from '../metrics.ts';
import { Budgets } from './budgets.ts';
import { Ledger, type SlowStatement } from './ledger.ts';
import { newWork, PARTS, sourceOf, type Area, type Work } from './work.ts';

/** Routes that wait on purpose (a long poll) or only say the pod is up: counted as calls, never as the hub's time. */
const IDLE = [/^GET \/(healthz|readyz)$/, /\/connector-pool\/lease$/];

/** What kind of work a request is, from its path and who asked. */
export function areaOf(name: string, path: string, caller: string): Area {
  if (IDLE.some((r) => r.test(name))) return 'idle';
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

  /** `db` is the database as it is before it is measured, so storing the ledger is never counted in it. */
  constructor(db: Db, log: Logger, metrics: LoadMetrics = createLoadMetrics()) {
    this.ledger = new Ledger(db, log);
    this.budgets = new Budgets(db, this.ledger, log);
    this.metrics = metrics;
  }

  /** A request's work, before anyone knows who asked: authentication names the caller (`ask`). */
  request(): Work {
    const work = newWork('request', 'people', 'anonymous', 'people', this.onWrite);
    work.loader = new Loader();
    return work;
  }

  /** Names who asks once authentication knows, and holds them to their budget on calls. */
  ask(work: Work, caller: string, orgId: string | undefined): void {
    work.caller = caller;
    work.source = sourceOf(caller);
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
    this.ledger.note('route', route, { calls: 1, ms, time: ms, peak: ms, bytes: r.bytes, errors: err, extra: r.status >= 400 && r.status < 500 ? 1 : 0 });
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

  /** A job whose worker lost its lease, or a job taken back from a worker that went quiet. */
  lease(what: 'lost' | 'reclaimed', kind: string): void {
    this.ledger.note('lease', `${what}\t${kind}`, { calls: 1 });
  }

  /** Each part's time, and what is left: the hub's own. */
  private split(work: Work, ms: number): Record<string, number> {
    const out: Record<string, number> = {};
    let spent = 0;
    for (const p of PARTS) {
      const t = work.parts[p].ms;
      if (!t) continue;
      out[p] = Math.round(t);
      spent += t;
    }
    out['own'] = Math.round(Math.max(0, ms - spent));
    return out;
  }

  private parts(work: Work, ms: number): void {
    let spent = 0;
    for (const p of PARTS) {
      const s = work.parts[p];
      if (!s.calls) continue;
      spent += s.ms;
      this.ledger.note('part', `${work.name}\t${p}`, { calls: s.calls, ms: s.ms, rows: s.rows });
      this.metrics.part.record(s.ms / 1000, { area: work.area, part: p });
    }
    // One `own` per piece of work, so its calls count the work.
    const own = Math.max(0, ms - spent);
    this.ledger.note('part', `${work.name}\town`, { calls: 1, ms: own });
    this.metrics.part.record(own / 1000, { area: work.area, part: 'own' });
  }
}

/** How many of a slow piece of work's statements it keeps, and how much of each one's text. */
const BUSIEST = 5;
const SQL_MAX = 400;

/** A piece of work's statements that took longest, all their calls together: what a slow call is first read for. */
export function busiest(work: Work): SlowStatement[] {
  return [...(work.statements ?? [])]
    .sort((a, b) => b[1].ms - a[1].ms)
    .slice(0, BUSIEST)
    .map(([sql, s]) => ({ sql: sql.replace(/\s+/g, ' ').trim().slice(0, SQL_MAX), calls: s.calls, ms: Math.round(s.ms) }));
}
