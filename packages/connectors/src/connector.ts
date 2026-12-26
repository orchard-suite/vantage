/**
 * The connector contract. A connector pulls from one kind of source and
 * yields batches; the hub schedules it, merges what it yields, and persists
 * the result. Everything a connector touches outside its own logic (network,
 * secrets, time, logging, cancellation) comes through the context, so a test
 * can run a connector against recorded responses.
 */
import type { z } from 'zod';
import type { Batch, CheckCall, Delivery } from './batch.ts';
import type { Kept } from './kept.ts';

export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}

/** Request options plus the TLS override Bun accepts, which the in-cluster kubectl path uses for the API server CA. */
export interface FetchInit extends RequestInit {
  tls?: { ca?: string; rejectUnauthorized?: boolean };
  /** Statuses the caller handles: they still throw, but log at debug, not as a failure. */
  expected?: readonly number[];
}

/** The shape of fetch a connector needs; the global fetch satisfies it, and a test hands in a recorded one. */
export type FetchLike = (input: string | URL | Request, init?: FetchInit) => Promise<Response>;

/** The app a run acts as: tokens for any resource that app may reach, from the issuer that vouches for it. */
export interface AppIdentity {
  /** An app-only access token for the scope, such as https://management.azure.com/.default. */
  token(scope: string): Promise<string>;
}

export interface ConnectorContext<C = unknown> {
  /** The validated instance configuration. */
  readonly config: C;
  /** Resolves a secret reference (`vault:orrery/token`, an env name, whatever the hub decides) to its value. */
  readonly secrets: (ref: string) => Promise<string>;
  readonly log: Logger;
  readonly now: () => Date;
  readonly signal: AbortSignal;
  readonly fetch: FetchLike;
  /** What outlasts the run, where the runner keeps it; absent, nothing does. */
  readonly kept?: Kept;
  /** The connector's own app, which a runner signs in as; absent outside a runner, where a kind falls back to the machine's own sign-in. */
  readonly identity?: AppIdentity;
  /** Where a run hands the hub a file's bytes ahead of its batch; absent outside a runner. */
  readonly files?: FileDrop;
}

/**
 * The hub's drop for a run's files (VAN-3076): a file goes once, by its
 * SHA-256, and a batch names it by that hash, so no batch carries bytes.
 */
export interface FileDrop {
  /** Sends a file when the hub lacks it, streamed and never held whole; answers its SHA-256 in hex. */
  put(body: ReadableStream<Uint8Array>, contentType: string): Promise<string>;
}

export interface Connector<C = unknown> {
  readonly id: string;
  /** Validated per instance; secrets are referenced, never inlined. */
  readonly configSchema: z.ZodType<C>;
  /**
   * The kind reads as the machine it runs on (a pod's own service account), not as
   * its connector's app, so only a runner of its own runs it; the shared pool never does.
   */
  readonly hostIdentity?: true;
  /**
   * The config with these fields of these kinds kept too, for a kind that
   * reads only some fields: the hub asks it when the connector feeds what
   * the hub keeps, such as the scope tree. A kind that keeps every field
   * needs none.
   */
  keepFields?(config: C, fields: Readonly<Record<string, readonly string[]>>): C;
  /**
   * The config with the tickets items name added, for a kind that reads a
   * tracker (VAN-3027): the hub hands it the keys items wait on or are
   * proven by, and the kind reports each one still open as an item with
   * the fact `ticket`. A ticket a run no longer reports is closed.
   */
  readTickets?(config: C, keys: readonly string[]): C;
  /**
   * The config asked to read everything again, not only what changed since
   * the last run, for a kind that mirrors a tracker: the hub asks it of a
   * copy whose push failed for good (VAN-3078), and the run says `full`.
   */
  readAll?(config: C): C;
  /**
   * The config asked to read these pages again, for a kind that mirrors a
   * wiki: the hub hands it each page it could not save, and the run reads
   * each one beside what changed, until the hub saves it.
   */
  readAgain?(config: C, pages: readonly string[]): C;
  /**
   * The config asked to read these tracker fields too, for a kind that
   * mirrors a tracker and reads only some fields by itself: the hub hands
   * it every field its mirror's mapping names, custom fields among them.
   */
  readFields?(config: C, fields: readonly string[]): C;
  /**
   * The config asked to fill these tracker fields, for a kind that mirrors a
   * tracker: the hub hands it each field whose label the mirror's items do
   * not carry yet, and the runs read those fields alone across every ticket,
   * a share each run, resuming where the last stopped, until one says it is
   * `done`.
   */
  fillFields?(config: C, fields: readonly string[]): C;
  /**
   * The config asked to read these tickets again, for a kind that mirrors a
   * tracker: the hub hands it the tickets the tracker's change events named.
   * With `net` false the run reads only those, and leaves its mark of what
   * changed where it was; with `net` true it reads what changed since that
   * mark as well, as every run of a mirror that hears no events does.
   */
  readKeys?(config: C, keys: readonly string[], net: boolean): C;
  /** For a kind that reads code (VAN-3037): whether this config reads the repository, named host/owner/name. */
  readsRepository?(config: C, repository: string): boolean;
  /** For a kind that reads code: every repository this config reads, each named host/owner/name. */
  repositories?(config: C): readonly string[];
  /** For a kind that reads code: the branch this config reads, when it names one; otherwise each repository's default branch. */
  readsBranch?(config: C): string | undefined;
  /**
   * The config with commits people named as proof added, each as
   * host/owner/name@sha: the run checks each is on the branch it reads and
   * reports it in `checked` on that repository's changes. Those in `verify`
   * were named as a pipeline (VAN-3070): the run also says whether the
   * commit's pipeline passed release-damnit verify.
   */
  checkCommits?(config: C, commits: readonly string[], verify?: readonly string[]): C;
  /**
   * The config with the commits whose release or pipeline an item waits on,
   * each as host/owner/name@sha: the run reports where each stands in
   * `ships` on that repository's changes.
   */
  followCommits?(config: C, commits: readonly string[]): C;
  /**
   * The config with what a commit's delivery evidence is read against
   * (VAN-3059): the branch globs and environments kinds name, and the
   * deployments to those environments of the repositories this config
   * reads. The run reports, per commit that names an item, the branches
   * and the first deployment per environment that carry it.
   */
  withDelivery?(config: C, delivery: Delivery): C;
  /**
   * The config with the named checks it is to call (VAN-3063), for a kind
   * that calls an estate's own service: the run makes each call and
   * reports its answer in `checks`.
   */
  withChecks?(config: C, calls: readonly CheckCall[]): C;
  discover(ctx: ConnectorContext<C>): AsyncIterable<Batch>;
}

export interface ConnectorRegistry {
  get(id: string): Connector | undefined;
  list(): readonly Connector[];
  register(connector: Connector): void;
}

export function createRegistry(connectors: readonly Connector[] = []): ConnectorRegistry {
  const byId = new Map<string, Connector>();
  const register = (c: Connector): void => {
    if (byId.has(c.id)) throw new Error(`connector ${c.id} is registered twice`);
    byId.set(c.id, c);
  };
  for (const c of connectors) register(c);
  return {
    get: (id) => byId.get(id),
    list: () => [...byId.values()],
    register,
  };
}

/** A logger that writes one JSON line per event to stdout. */
export function consoleLogger(base: LogFields = {}): Logger {
  const emit = (level: string, message: string, fields?: LogFields): void => {
    console.log(JSON.stringify({ level, time: new Date().toISOString(), message, ...base, ...fields }));
  };
  return {
    debug: (m, f) => emit('debug', m, f),
    info: (m, f) => emit('info', m, f),
    warn: (m, f) => emit('warn', m, f),
    error: (m, f) => emit('error', m, f),
  };
}

export interface LogRecord {
  readonly level: 'debug' | 'info' | 'warn' | 'error';
  readonly message: string;
  readonly fields: LogFields;
}

export interface MemoryLogger extends Logger {
  readonly records: LogRecord[];
}

/** A logger tests read back. */
export function memoryLogger(): MemoryLogger {
  const records: LogRecord[] = [];
  const push = (level: LogRecord['level']) => (message: string, fields: LogFields = {}) => {
    records.push({ level, message, fields });
  };
  return { records, debug: push('debug'), info: push('info'), warn: push('warn'), error: push('error') };
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
    body: string,
  ) {
    super(`${status} from ${url}: ${body.slice(0, 200)}`);
    this.name = 'HttpError';
  }
}

/** GET or POST JSON and parse the body; a non-2xx status throws with the body text for the log. */
export async function fetchJson<T = unknown>(ctx: Pick<ConnectorContext, 'fetch' | 'signal' | 'log'>, url: string, init: FetchInit = {}): Promise<T> {
  ctx.log.debug('http request', { url, method: init.method ?? 'GET' });
  const { expected, ...rest } = init;
  const res = await ctx.fetch(url, { ...rest, signal: ctx.signal });
  if (!res.ok) {
    const text = await res.text();
    if (expected?.includes(res.status)) ctx.log.debug('http request answered as expected', { url, status: res.status });
    else ctx.log.error('http request failed', { url, status: res.status });
    throw new HttpError(res.status, url, text);
  }
  return (await res.json()) as T;
}

/** A request whose answer is not JSON, such as a log: the response once it is ok, or a redirect asked for with `redirect: manual`; any other answer throws its HttpError. */
export async function fetchOk(ctx: Pick<ConnectorContext, 'fetch' | 'signal' | 'log'>, url: string, init: FetchInit = {}): Promise<Response> {
  ctx.log.debug('http request', { url, method: init.method ?? 'GET' });
  const { expected, ...rest } = init;
  const res = await ctx.fetch(url, { ...rest, signal: ctx.signal });
  if (!res.ok && !(res.status >= 300 && res.status < 400 && rest.redirect === 'manual')) {
    const text = await res.text();
    if (expected?.includes(res.status)) ctx.log.debug('http request answered as expected', { url, status: res.status });
    else ctx.log.error('http request failed', { url, status: res.status });
    throw new HttpError(res.status, url, text);
  }
  return res;
}

interface Tagged<T> {
  readonly etag: string;
  readonly body: T;
}

function taggedOf<T>(v: unknown): Tagged<T> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const t = v as { etag?: unknown; body?: unknown };
  return typeof t.etag === 'string' && 'body' in t ? { etag: t.etag, body: t.body as T } : undefined;
}

/**
 * GET JSON the way fetchJson does, keeping the answer under its URL with the
 * tag the source named. The next ask sends the tag back; a 304 answers with
 * the kept body. Without `ctx.kept`, or from a source that names no tag, it
 * is a plain GET.
 */
export async function fetchJsonTagged<T = unknown>(ctx: Pick<ConnectorContext, 'fetch' | 'signal' | 'log' | 'kept'>, url: string, init: Omit<FetchInit, 'headers'> & { headers?: Record<string, string> } = {}): Promise<{ body: T; kept: boolean }> {
  const before = taggedOf<T>(ctx.kept?.get(url));
  const headers = before ? { ...init.headers, 'if-none-match': before.etag } : init.headers;
  ctx.log.debug('http request', { url, method: 'GET', tagged: before !== undefined });
  const res = await ctx.fetch(url, { ...init, ...(headers ? { headers } : {}), signal: ctx.signal });
  if (res.status === 304 && before) return { body: before.body, kept: true };
  if (!res.ok) {
    const text = await res.text();
    ctx.log.error('http request failed', { url, status: res.status });
    throw new HttpError(res.status, url, text);
  }
  const body = (await res.json()) as T;
  const etag = res.headers.get('etag');
  if (ctx.kept && etag) ctx.kept.set(url, { etag, body } satisfies Tagged<T>);
  return { body, kept: false };
}
