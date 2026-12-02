/**
 * The connector runner: one connector, run outside the hub as its own app.
 * It signs in to the issuer as the connector's app (with a workload identity
 * token file, or a client secret), reads its settings from the hub, runs
 * the connector kind they name, and pushes the batch. The same app reads
 * the systems the connector covers (the run's `identity`), so what it may
 * see is exactly what its app may see. A secret a connector names is a Key
 * Vault URL read as that app (`secrets.ts`), or, on a runner of the
 * connector's own, a variable of the runner's environment; never the hub.
 * In the shared pool (`pool.ts`) a run reads no environment and refuses a
 * kind that reads as the machine it runs on.
 * What the connector keeps between runs is read from the hub before the run
 * and stored back after its batch is pushed, when it changed; the hub holds
 * it as bytes it never reads. A run that fails before it pushes is reported
 * to the hub, with the pool's run when it has one, then rethrown, and keeps
 * only what it held (`Kept.hold`): its progress, never the mark of a batch
 * that did not land. Every call to the hub asks the app's sign-in for its
 * token, which is asked again a minute before it lapses, and a call the hub
 * refuses as signed out goes once more with a new one, so a run longer
 * than its token lives still pushes. A batch too big for one push goes as several (`splitBatch`):
 * its repository histories in partial slices, then the full read last.
 * A run that cannot sign in or read its settings cannot report;
 * in the pool, the hub records that failure from the pool's word.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { splitBatch, type Batch } from './batch.ts';
import type { AppIdentity, ConnectorRegistry, FetchLike, FileDrop, Logger } from './connector.ts';
import { decodeKept, encodeKept, keptStore, type KeptStore } from './kept.ts';
import { mediaType } from './media-type.ts';
import { runConnector } from './run.ts';
import { secretResolver } from './secrets.ts';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface RunnerOptions {
  /** The hub, for example https://vantage.example.com. */
  readonly hub: string;
  /** The connector id (from the hub's connector page or API). */
  readonly connector: string;
  /** The OAuth token endpoint, for example https://login.microsoftonline.com/<tenant>/oauth2/v2.0/token. */
  readonly tokenUrl: string;
  readonly clientId: string;
  /** The scope to ask for: the hub's application id URI with /.default (Entra), for example api://<hub client id>/.default. */
  readonly scope: string;
  /** Exactly one: a file holding a signed assertion the issuer trusts (a projected service account token), or a client secret. */
  readonly assertionFile?: string | undefined;
  readonly clientSecret?: string | undefined;
  readonly registry: ConnectorRegistry;
  readonly log: Logger;
  readonly fetch?: FetchLike;
  /** Resolves a secret reference a connector kind names; default a Key Vault URL read as the app, or, outside the pool, the environment variable of that name. */
  readonly secrets?: (ref: string) => Promise<string>;
  /** Seconds the connector may run; default 600. */
  readonly timeoutSeconds?: number;
  /** A run in the shared pool: no environment secrets, and no kind that reads as the machine it runs on. */
  readonly pooled?: boolean;
  /** Stops the run early, such as when the pool shuts down. */
  readonly signal?: AbortSignal;
  /** The pool's run this is, so a failure the runner reports is that run's. */
  readonly job?: string;
}

export interface RunnerOutcome {
  readonly connector: string;
  readonly kind: string;
  readonly entities: number;
  readonly relations: number;
  readonly job: string | null;
}

interface Settings {
  readonly id: string;
  readonly slug: string;
  readonly connector: string;
  readonly config: unknown;
  readonly blocked: string | null;
}

type ClientCredentials = Pick<RunnerOptions, 'tokenUrl' | 'clientId' | 'assertionFile' | 'clientSecret'>;

/** An app-only access token for the scope, by the client credentials grant, with the seconds it lasts. */
async function grant(o: ClientCredentials, scope: string, fetchImpl: FetchLike): Promise<{ token: string; expiresIn: number }> {
  if (Boolean(o.assertionFile) === Boolean(o.clientSecret)) throw new Error('a runner needs exactly one of an assertion file and a client secret');
  const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: o.clientId, scope });
  if (o.assertionFile) {
    // Read on every grant: the kubelet replaces a projected token before it expires.
    form.set('client_assertion_type', 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer');
    form.set('client_assertion', readFileSync(o.assertionFile, 'utf8').trim());
  } else form.set('client_secret', o.clientSecret!);
  const res = await fetchImpl(o.tokenUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString() });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number | string; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) throw new Error(`the issuer refused the client ${o.clientId} for ${scope}: ${body.error ?? res.status} ${body.error_description?.split('\n')[0] ?? ''}`.trim());
  return { token: body.access_token, expiresIn: Number(body.expires_in ?? 3600) };
}

/** An app's sign-in: an identity, and a way to drop a token a service refused, so the next ask gets a new one. */
export interface AppSignIn extends AppIdentity {
  forget(scope: string): void;
}

/** The app as an identity a run reads with: one token per scope, asked again a minute before it lapses. */
export function appIdentity(o: ClientCredentials, fetchImpl: FetchLike): AppSignIn {
  const held = new Map<string, { token: string; until: number }>();
  return {
    async token(scope) {
      const h = held.get(scope);
      if (h && h.until > Date.now()) return h.token;
      const g = await grant(o, scope, fetchImpl);
      held.set(scope, { token: g.token, until: Date.now() + (g.expiresIn - 60) * 1000 });
      return g.token;
    },
    forget: (scope) => void held.delete(scope),
  };
}

/** A request to the hub, signed in as the app now: with a token that is still good, and once more with a new one when the hub answers 401. */
export type HubFetch = (url: string, init?: RequestInit) => Promise<Response>;

export function hubFetch(fetchImpl: FetchLike, signIn: AppSignIn, scope: string, log: Logger): HubFetch {
  const send = async (url: string, init: RequestInit): Promise<Response> => fetchImpl(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), authorization: `Bearer ${await signIn.token(scope)}` } });
  return async (url, init = {}) => {
    const res = await send(url, init);
    if (res.status !== 401) return res;
    await res.body?.cancel().catch(() => undefined);
    log.info('hub refused the token; signing in again', { url: new URL(url).pathname });
    signIn.forget(scope);
    return send(url, init);
  };
}

/** What the connector kept from its last run; a hub without the route, or a failed read, keeps nothing and the run reads afresh. */
async function readKept(hub: HubFetch, url: string, log: Logger): Promise<KeptStore> {
  try {
    const res = await hub(url);
    if (res.status === 204 || res.status === 404) {
      log.info('connector kept none', { status: res.status });
      return keptStore();
    }
    if (!res.ok) throw new Error(`${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const entries = decodeKept(bytes);
    log.info('connector kept read', { entries: Object.keys(entries).length, bytes: bytes.length });
    return keptStore(entries);
  } catch (err) {
    log.warn('connector kept unreadable', { error: (err as Error).message });
    return keptStore();
  }
}

/** Stores what the run kept, when it changed; a failure costs the next run its reuse, never this run. */
async function storeKept(hub: HubFetch, url: string, entries: Record<string, unknown>, log: Logger): Promise<void> {
  const bytes = encodeKept(entries);
  try {
    const res = await hub(url, { method: 'PUT', headers: { 'content-type': 'application/gzip' }, body: bytes });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
    log.info('connector kept stored', { entries: Object.keys(entries).length, bytes: bytes.length });
  } catch (err) {
    log.warn('connector kept not stored', { error: (err as Error).message, bytes: bytes.length });
  }
}

/** The hub's file drop for one connector: a file the hub already holds is never sent again. */
export function hubFiles(hub: HubFetch, base: string, log: Logger): FileDrop {
  return {
    // The hash names the file before it is sent, so the file is spooled to the run's disk as it is hashed, then sent from there.
    async put(body, contentType) {
      const dir = await mkdtemp(join(tmpdir(), 'vantage-file-'));
      const spool = join(dir, 'file');
      try {
        const hash = createHash('sha256');
        // Read and written a chunk at a time: a stream handed whole to Bun.write can stall.
        const file = await open(spool, 'w');
        let bytes = 0;
        const reader = body.getReader();
        try {
          for (let r = await reader.read(); !r.done; r = await reader.read()) {
            hash.update(r.value);
            await file.write(r.value);
            bytes += r.value.length;
          }
        } finally {
          await file.close();
        }
        const sha = hash.digest('hex');
        const url = `${base}/${sha}`;
        const head = await hub(url, { method: 'HEAD' });
        if (head.ok) return sha;
        const res = await hub(url, { method: 'PUT', headers: { 'content-type': mediaType(contentType), 'content-length': String(bytes) }, body: Bun.file(spool) });
        if (!res.ok) throw new Error(`the hub refused a file of ${bytes} bytes: ${res.status} ${(await res.text()).slice(0, 200)}`);
        log.info('connector file sent', { sha, bytes });
        return sha;
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

export async function runConnectorOnce(o: RunnerOptions): Promise<RunnerOutcome> {
  const fetchImpl: FetchLike = o.fetch ?? fetch;
  const hub = o.hub.replace(/\/$/, '');
  const log = o.log;
  log.info('runner start', { hub, connector: o.connector, clientId: o.clientId, pooled: o.pooled ?? false });
  const identity = appIdentity(o, fetchImpl);
  const signedIn = hubFetch(fetchImpl, identity, o.scope, log);
  const call = async (path: string, init: RequestInit = {}): Promise<Record<string, unknown>> => {
    const res = await signedIn(`${hub}/api/v1${path}`, { ...init, headers: { 'content-type': 'application/json' } });
    const text = await res.text();
    const what = `${init.method ?? 'GET'} ${path}`;
    // A gateway in front of the hub answers with its own page, not JSON, while the hub restarts.
    let body: Record<string, unknown> | null = {};
    try {
      if (text) body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      body = null;
    }
    if (!res.ok) throw new Error(`${what}: ${res.status} ${String(body?.['error'] ?? text.split('\n')[0]!.slice(0, 200))}`);
    if (!body) throw new Error(`${what}: ${res.status} answered with something that is not JSON`);
    return body;
  };
  const settings = (await call(`/connector/${encodeURIComponent(o.connector)}`)) as unknown as Settings;
  const keptUrl = `${hub}/api/v1/connector/${encodeURIComponent(settings.id)}/kept`;
  let kept: KeptStore | undefined;
  let landed = false;
  try {
    if (settings.blocked) throw new Error(`the hub will not take a batch: ${settings.blocked}`);
    let batch: Batch;
    if (settings.connector === 'push') throw new Error('a push connector has no kind to run; push to it from your own script');
    const kind = o.registry.get(settings.connector);
    if (!kind) throw new Error(`this runner has no connector kind ${settings.connector}; known: ${o.registry.list().map((c) => c.id).join(', ')}`);
    if (o.pooled && kind.hostIdentity) throw new Error(`a ${kind.id} connector reads as the machine it runs on, so it needs a runner of its own, not the shared pool`);
    kept = await readKept(signedIn, keptUrl, log);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`connector run exceeded ${o.timeoutSeconds ?? 600}s`)), (o.timeoutSeconds ?? 600) * 1000);
    const stop = (): void => controller.abort(o.signal?.reason ?? new Error('the runner stopped'));
    o.signal?.addEventListener('abort', stop, { once: true });
    try {
      const secrets = o.secrets ?? secretResolver({ identity, fetch: fetchImpl, log, ...(o.pooled ? {} : { env: process.env }) });
      const files = hubFiles(signedIn, `${hub}/api/v1/connector/${encodeURIComponent(settings.id)}/files`, log);
      batch = (await runConnector(kind, { config: settings.config, secrets, log, now: () => new Date(), signal: controller.signal, fetch: fetchImpl, kept, identity, files }, settings.slug)).batch;
    } finally {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', stop);
    }
    const pushes = splitBatch(batch);
    if (pushes.length > 1) log.info('runner batch split', { pushes: pushes.length, repositories: batch.changes?.length ?? 0 });
    let pushed: Record<string, unknown> = {};
    for (const b of pushes) pushed = await call(`/connector/${encodeURIComponent(settings.id)}/batches`, { method: 'POST', body: JSON.stringify(b) });
    landed = true;
    if (kept.changed()) await storeKept(signedIn, keptUrl, kept.entries(), log);
    else log.info('connector kept unchanged', { entries: Object.keys(kept.entries()).length });
    const outcome = { connector: settings.slug, kind: settings.connector, entities: batch.entities.length, relations: batch.relations.length, job: typeof pushed['job'] === 'string' ? pushed['job'] : null };
    log.info('runner end', { ...outcome });
    return outcome;
  } catch (err) {
    const message = (err as Error).message;
    log.error('runner failed', { connector: settings.slug, error: message });
    // What it held is its progress: a batch that did not land leaves the next run that, and nothing it set.
    const held = landed ? undefined : kept?.held();
    if (held) await storeKept(signedIn, keptUrl, held, log);
    await call(`/connector/${encodeURIComponent(settings.id)}/failures`, { method: 'POST', body: JSON.stringify({ error: message.slice(0, 4000), ...(o.job ? { job: o.job } : {}) }) }).catch((e: Error) => log.warn('runner could not report the failure', { error: e.message }));
    throw err;
  }
}
