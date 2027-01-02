/**
 * The way to a person's file store: a live session at the runtime's gate
 * (VAN-5028), as the person. Opening one costs two trips, so a process
 * keeps one for each person, and for each chat of theirs, for as long as they keep asking, a little
 * while past the last ask, and ends it after the answer has gone. A
 * session whose secret stopped working, because it ended or a switch of
 * the person's tools went off, is opened again once.
 *
 * A file crosses the gate as a stream when the gate says it carries one,
 * so no program on the way holds it whole; a gate from before it could
 * takes a file inside a call, and only a small one.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, conflict, forbidden } from '../http.ts';
import { answerOf, gateCall, ownLimit, signInLink, silent, waitOf, type GateSaid } from '../live/gate.ts';
import { endLive, openLive, type LiveOpen } from '../live/session.ts';

/** How long a session waits for the person's next ask, and the longest one is kept, so a change to what they may use reaches them. */
const IDLE_MS = 30_000;
const AGE_MS = 5 * 60_000;
/** The longest a page waits for the store: past it the page says so, and what it shows already stays. */
export const PAGE_LIMIT_MS = 10_000;
/** The longest one file may take to cross, unless its tool may take longer. */
const FILE_LIMIT_MS = 15 * 60_000;
/** The largest file a call carries inside it, in bytes: what a gate that carries no stream takes. */
export const CALL_FILE = 10 << 20;

export type Tool = 'read' | 'save' | 'cells' | 'restore' | 'preview' | 'share';
/** One call to a tool of the person's file template: read, save, set cells, restore a version, ask for a preview, or share. */
export type Call = (tool: Tool, inputs: Record<string, unknown>) => Promise<GateSaid>;

/** A file's bytes on their way: how many, the version they are of, and the whole file's size when only a part was asked for. */
export interface Coming {
  readonly body: ReadableStream<Uint8Array>;
  readonly type: string;
  readonly stamp?: string;
  readonly size?: number;
}

/** A person's file store, while a session is open. */
export interface Store {
  readonly call: Call;
  readonly has: (tool: Tool) => boolean;
  /** The largest file that crosses, in bytes. */
  readonly maxFile: number;
  /** Takes a file, or the part of it from `from` up to `to`. */
  readonly take: (path: string, how?: { readonly query?: Record<string, string>; readonly from?: number; readonly to?: number }) => Promise<Coming>;
  /** Sends a file, over the version `stamp` names, or as a new one; answers what the store said. */
  readonly send: (path: string, type: string, bytes: Uint8Array | ReadableStream<Uint8Array>, stamp?: string) => Promise<GateSaid>;
}

/** How long one ask may take, and the asker's own signal, which drops the call once they are gone. */
export interface Asking {
  readonly limitMs?: number;
  readonly signal?: AbortSignal;
}

interface Shared {
  readonly opening: ReturnType<typeof openLive>;
  readonly born: number;
  users: number;
  stale: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/** The sessions each hub in this process holds, by its own way out to the network, so two hubs never share one. */
const pools = new WeakMap<object, Map<string, Shared>>();
const poolOf = (ctx: AppContext): Map<string, Shared> => {
  let pool = pools.get(ctx.fetch);
  if (!pool) pools.set(ctx.fetch, (pool = new Map()));
  return pool;
};

async function close(ctx: AppContext, orgId: string, s: Shared): Promise<void> {
  clearTimeout(s.timer);
  const opened = await s.opening.catch(() => undefined);
  if (opened && 'open' in opened) await endLive(ctx, orgId, opened.open.id).catch((err: unknown) => ctx.log.warn('files.session.end.failed', { error: err as Error }));
}

function borrow(ctx: AppContext, p: Principal): { readonly s: Shared; readonly done: () => void } {
  const pool = poolOf(ctx);
  const key = `${p.orgId}:${p.userId}:${p.conversation ?? ''}`;
  let s = pool.get(key);
  if (!s || s.stale || Date.now() - s.born > AGE_MS) {
    if (s) s.stale = true;
    s = { opening: openLive(ctx, { orgId: p.orgId, userId: p.userId, conversationId: p.conversation }), born: Date.now(), users: 0, stale: false };
    pool.set(key, s);
  }
  const mine = s;
  clearTimeout(mine.timer);
  mine.users += 1;
  return {
    s: mine,
    done: () => {
      mine.users -= 1;
      if (mine.users > 0) return;
      const end = (): void => {
        if (pool.get(key) === mine) pool.delete(key);
        void close(ctx, p.orgId, mine);
      };
      if (mine.stale) return end();
      mine.timer = setTimeout(end, IDLE_MS);
      mine.timer.unref?.();
    },
  };
}

/** Ends every session this hub holds for its people's files: it is stopping, or a switch of their tools moved. */
export async function endShared(ctx: AppContext, orgId?: string): Promise<void> {
  const pool = poolOf(ctx);
  const ending = [...pool].filter(([key]) => orgId === undefined || key.startsWith(`${orgId}:`));
  for (const [key] of ending) pool.delete(key);
  await Promise.all(ending.map(([key, s]) => ((s.stale = true), close(ctx, key.split(':')[0]!, s))));
}

/** The gate no longer takes the session's secret. */
interface Ended {
  readonly ended: true;
}
const ENDED = 'the file store stopped answering; try again';

/** Runs `use` with the person's file store. */
export async function withStore<T>(ctx: AppContext, p: Principal, use: (store: Store) => Promise<T>, by: Asking = {}): Promise<T> {
  // The store answers the person it is opened as, so an admin who looks at the hub as someone never reaches theirs.
  if (p.viewAs) throw forbidden("a person's files do not open while you view as them");
  const asking: Asking = { ...ownLimit(p), ...by };
  const template = ctx.config.SPROUT_FILES_TEMPLATE;
  const held: (() => void)[] = [];
  const open = async (): Promise<{ readonly live: LiveOpen; readonly s: Shared }> => {
    const { s, done } = borrow(ctx, p);
    held.push(done);
    const opened = await s.opening;
    if (!opened || 'failed' in opened) {
      s.stale = true;
      if (!opened) throw conflict(`no file store reaches your files: an admin switches on the ${template} template in Sprout's tools`);
      throw new HttpError(503, `your file store could not be reached: ${opened.failed}`);
    }
    if (!opened.open.tools.some((t) => t.id === `${template}.read`)) {
      s.stale = true;
      throw conflict(`your tools hold no ${template} template: an admin switches it on in Sprout's tools`);
    }
    return { live: opened.open, s };
  };
  try {
    let at = await open();
    let again = true;
    /** Runs one ask; a session that ended is opened again, once, since the gate did nothing with the ask. */
    const once = async <A extends object>(ask: (live: LiveOpen) => Promise<A | Ended>): Promise<Exclude<A, Ended>> => {
      let a = await ask(at.live);
      if ('ended' in a && again) {
        again = false;
        at.s.stale = true;
        at = await open();
        a = await ask(at.live);
      }
      if ('ended' in a) throw new HttpError(503, ENDED);
      return a as Exclude<A, Ended>;
    };
    const signIn = (): HttpError => {
      const link = signInLink(ctx, at.live.person);
      return forbidden(`sign in for your files once first${link ? `: ${link}` : ''}`);
    };
    const call: Call = async (tool, inputs) => {
      const a = await once((live) => gateCall(ctx, live, `${template}.${tool}`, inputs, asking));
      if ('unreachable' in a) throw new HttpError(503, a.unreachable);
      if (!('said' in a)) throw new HttpError(503, ENDED);
      if (a.said.consent) throw signIn();
      return a.said;
    };
    const wire = async (method: 'GET' | 'PUT', path: string, headers: Record<string, string>, body?: ReadableStream<Uint8Array> | Uint8Array): Promise<Response> => {
      const id = `${template}.${method === 'GET' ? 'read' : 'save'}`;
      const limit = Math.max(FILE_LIMIT_MS, waitOf(at.live.tools.find((t) => t.id === id)));
      const signal = AbortSignal.any([AbortSignal.timeout(limit), ...(asking.signal ? [asking.signal] : [])]);
      const res = await once<Response>(async (live) => {
        const init = { method, headers: { ...headers, 'graft-path': path, authorization: `Bearer ${live.secret}` }, signal, ...(body ? { body: body as BodyInit, duplex: 'half' } : {}) };
        const r = await ctx.fetch(`${live.gate}/tools/${encodeURIComponent(id)}/file`, silent(init as RequestInit)).catch((err: unknown) => {
          throw new HttpError(503, `the file did not cross: ${(err as Error).name === 'TimeoutError' ? 'it took too long' : 'the gate did not answer'}`);
        });
        // A body read once cannot be sent again.
        return r.status === 401 && !(body instanceof ReadableStream) ? { ended: true as const } : r;
      });
      if (res.status === 401) throw new HttpError(503, ENDED);
      return res;
    };
    /** What the gate or the store said in place of a file, as a call's answer reads. */
    const saidOf = async (res: Response): Promise<GateSaid> => {
      if (res.headers.get('graft-answer') === 'gate') {
        const said = (await res.json()) as GateSaid;
        if (said.consent) throw signIn();
        return said;
      }
      const words = await res.text();
      if (res.headers.get('graft-answer') !== 'product') throw new HttpError(503, `the tool could not be called (${res.status})`);
      const stamp = res.headers.get('etag');
      const why = res.status === 412 ? "412 Precondition Failed: the file changed since it was read, or a new file's name is taken." : res.status === 423 ? '423 Locked: the file is open somewhere, so it cannot be saved over now. A change to a file open in its app is made there' : `${res.status} ${res.statusText || (res.ok ? 'OK' : 'refused')}`;
      return { state: res.ok ? 'succeeded' : 'failed', text: `${why}${stamp ? `\nstamp: ${stamp}` : ''}\n${words}` };
    };
    const maxFile = at.live.maxFile ?? CALL_FILE;
    return await use({
      call,
      has: (tool) => at.live.tools.some((t) => t.id === `${template}.${tool}`) || at.live.hubTools.includes(`${template}.${tool}`),
      maxFile,
      take: async (path, how = {}) => {
        const part = how.from !== undefined || how.to !== undefined;
        if (at.live.maxFile === undefined) {
          const got = await call('read', { path, ...(how.query ? { query: how.query } : {}), save: true });
          if (got.state !== 'succeeded' || !got.file?.data) throw refused(got);
          const all = Uint8Array.from(Buffer.from(got.file.data, 'base64'));
          const bytes = part ? all.slice(how.from ?? 0, how.to) : all;
          const stamp = answerOf(got.text).stamp;
          return { body: new Blob([bytes]).stream() as ReadableStream<Uint8Array>, type: got.file.type, size: all.length, ...(stamp ? { stamp } : {}) };
        }
        const res = await wire('GET', path, {
          ...(how.query ? { 'graft-query': new URLSearchParams(how.query).toString() } : {}),
          ...(part ? { range: `bytes=${how.from ?? 0}-${how.to === undefined ? '' : how.to - 1}` } : {}),
        });
        if (res.headers.get('graft-answer') !== 'product' || !res.ok || !res.body) throw refused(await saidOf(res));
        const whole = /\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1] ?? (part ? undefined : res.headers.get('content-length'));
        const stamp = res.headers.get('etag');
        return { body: res.body as ReadableStream<Uint8Array>, type: res.headers.get('content-type') ?? 'application/octet-stream', ...(stamp ? { stamp } : {}), ...(whole ? { size: Number(whole) } : {}) };
      },
      send: async (path, type, bytes, stamp) => {
        if (at.live.maxFile === undefined) {
          const whole = bytes instanceof Uint8Array ? bytes : await bytesOf(bytes, CALL_FILE);
          if (whole.length > CALL_FILE) throw tooLarge(CALL_FILE);
          return call('save', { method: 'PUT', path, file: { type, data: Buffer.from(whole).toString('base64') }, ...(stamp ? { stamp } : {}) });
        }
        if (bytes instanceof Uint8Array && bytes.length > maxFile) throw tooLarge(maxFile);
        return saidOf(await wire('PUT', path, { 'content-type': type, ...(stamp ? { 'if-match': stamp } : {}) }, bytes));
      },
    });
  } finally {
    for (const done of held) done();
  }
}

export const tooLarge = (max: number): HttpError => new HttpError(413, `a file here is at most ${Math.floor(max / (1 << 20))} MB`);

/** A stream's bytes, whole, refused past `max`. */
export async function bytesOf(body: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let n = 0;
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    n += chunk.length;
    if (n > max) throw tooLarge(max);
    parts.push(chunk);
  }
  return new Uint8Array(Buffer.concat(parts, n));
}

/** The store's refusal as the reader gets it: a stale or open file is a conflict, anything else what the store said. */
export function refused(said: GateSaid): HttpError {
  const { status, body } = answerOf(said.text);
  const why = said.text.split('\n')[0] ?? 'the store refused it';
  if (status === 404) return new HttpError(404, 'no such file in your store');
  // A file open in its app is changed there: in Word or PowerPoint through Sprout's pane.
  if (status === 423) return conflict(`${/[.!?]$/.test(why) ? why : `${why}.`} Open Sprout's pane in Word or PowerPoint to change it there.`);
  if (said.state === 'refused' || status === 412) return conflict(why);
  return new HttpError(502, `the store answered ${why}${body ? `: ${body.slice(0, 200)}` : ''}`);
}

/** A call's JSON answer; a refusal throws as its reader gets it. */
export async function asked<T>(store: Pick<Store, 'call'>, inputs: Record<string, unknown>, tool: Tool = 'read'): Promise<T> {
  const said = await store.call(tool, inputs);
  // A file the store will not let this person read is, to them, not there.
  if (tool === 'read' && said.state !== 'succeeded' && answerOf(said.text).status === 403) throw new HttpError(404, 'no such file in your store');
  if (said.state !== 'succeeded') throw refused(said);
  const body = answerOf(said.text).body.trim();
  return (body ? JSON.parse(body) : {}) as T;
}
