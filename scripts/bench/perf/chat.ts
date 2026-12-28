/**
 * Sprout's line under load: every person with a chat open, chatting at
 * once, each answer streamed by a scripted host through the shared host's
 * line (`/shared-host/frames`, ORC-0077) to the page. One load is one
 * message: from the person's send to the first piece of its answer on
 * their page's event stream. The load also waits for the answer's end, as
 * a person reads it before they write again.
 *
 * The bench holds the line as the runtime's leader does (`line-up.ts`), with the
 * contract's reference host and its scripted agent in place of the
 * sandboxes, so the time is the hub's and the line's, never a model's or a
 * sandbox's. The shared host is turned on in the bench's own copy of the
 * hub, its lead becomes its Platform admin there so the runtime's own
 * agent may hold the line, and each person's chat is made straight in the
 * database, on the shared host, so no catalog is needed beside the hub.
 *
 * How a person chats is made up, not measured: no ledger counts chats
 * yet. A model writes a piece every `PIECE_MS`, an answer is `ASKS.long`'s
 * count, ten lines to a piece, and a person reads for `READ_MS` on average
 * before they write again.
 */
import { ASKS, eventData, ReferenceHost } from '../../../packages/host/src/index.ts';
import type { Db } from '../../../packages/hub/src/db/db.ts';
import { connectPostgres } from '../../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../../packages/hub/src/log.ts';
import { SPROUT_API } from '../../../packages/hub/src/sprout/paths.ts';
import { SHARED_HOST } from '../../../packages/hub/src/sprout/hosts.ts';
import { createConversation } from '../../../packages/hub/src/sprout/store.ts';
import type { BenchHub } from '../hub-process.ts';
import { holdLine, legs, type Legs } from './line-up.ts';
import { UNANSWERED } from './room.ts';

/** The scripted agent's pause between two pieces of an answer: a model writing about 25 pieces a second. */
export const PIECE_MS = 40;
/** How long a person reads an answer and writes the next message, on average. */
export const READ_MS = 20_000;
/** The longest a load waits for the first piece, and then for the answer's end, before it fails. */
const FIRST_MS = 30_000;
const END_MS = 120_000;

/** What a person waits on when they send: the first piece of the answer, and its end. */
export interface ChatLoad {
  readonly ms: number;
  readonly error?: string;
}

interface Seen {
  readonly seq: number;
  readonly kind: string;
}

/** One person's open chat: its page's event stream, read for as long as the run lasts. */
export class ChatDoor {
  private held = 0;
  private waiting: ((e: Seen) => void)[] = [];
  private failed: string | undefined;

  constructor(
    private readonly url: string,
    private readonly email: string,
    private readonly origin: string,
    readonly conversation: string,
    signal: AbortSignal,
  ) {
    void this.read(signal);
  }

  private headers(): Record<string, string> {
    return { 'x-forwarded-user': this.email, 'x-forwarded-email': this.email, origin: this.origin };
  }

  /** The page's stream: the events as the app reads them, opened again from the last one when it drops. */
  private async read(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      try {
        const res = await fetch(`${this.url}${SPROUT_API}/${this.conversation}/events?after=${this.held}`, { headers: { ...this.headers(), accept: 'text/event-stream' }, signal });
        if (!res.ok || !res.body) throw new Error(`${res.status} ${(await res.text()).slice(0, 120)}`);
        for await (const data of eventData(res.body)) {
          const e = JSON.parse(data) as Seen;
          this.held = Math.max(this.held, e.seq);
          for (const w of this.waiting.splice(0)) w(e);
        }
      } catch (err) {
        if (signal.aborted) return;
        this.failed = `the page's stream: ${(err as Error).message.slice(0, 120)}`;
        await Bun.sleep(1000);
      }
    }
  }

  /** Waits for the first event after `after` of a kind, up to `ms`. */
  private next(kind: string, after: number, ms: number): Promise<number | undefined> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter((w) => w !== look);
        resolve(undefined);
      }, ms);
      const look = (e: Seen): void => {
        if (e.seq > after && e.kind === kind) {
          clearTimeout(timer);
          return resolve(performance.now());
        }
        this.waiting.push(look);
      };
      this.waiting.push(look);
    });
  }

  /** Sends one message and times its answer's first piece on the page; answers once the answer has ended. */
  async send(): Promise<ChatLoad> {
    const after = this.held;
    const first = this.next('text', after, FIRST_MS);
    const end = this.next('turn.ended', after, END_MS);
    const t0 = performance.now();
    legs.set(this.conversation, { send: t0, commands: [] });
    const res = await fetch(`${this.url}${SPROUT_API}/${this.conversation}/send`, { method: 'POST', headers: { ...this.headers(), 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ type: 'send', text: ASKS.long }) }).catch((err: Error) => err);
    if (res instanceof Error || res.status >= 400) {
      const why = res instanceof Error ? res.message : `${res.status} ${(await res.text()).slice(0, 120)}`;
      return { ms: performance.now() - t0, error: `${res instanceof Error ? UNANSWERED : ''}POST ${SPROUT_API}/:id/send: ${why}` };
    }
    await res.body?.cancel();
    const at = await first;
    if (at === undefined) return { ms: performance.now() - t0, error: `no piece of the answer on the page within ${FIRST_MS / 1000} s${this.failed ? `; ${this.failed}` : ''}` };
    const leg = legs.get(this.conversation);
    if (leg) walked.push({ ...leg, page: at });
    const ended = await end;
    return { ms: at - t0, ...(ended === undefined ? { error: `the answer did not end within ${END_MS / 1000} s` } : {}) };
  }
}

/** Each message's legs to its first piece on the page, as they were walked. */
const walked: (Legs & { page: number })[] = [];

/** Where a first piece's time went, leg by leg, p50/p95/p99 in ms: the whole, sent to its first command on the line, to the host's first piece (an open waits here for the host's answer), waiting for a batch, the batch's POST, and the hub's notice to the page. */
function legsLine(of: readonly (Legs & { page: number })[] = walked): string {
  const q = (xs: number[], p: number): number => Math.round(xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? 0);
  const leg = (name: string, f: (w: Legs & { page: number }) => number | undefined): string => {
    const xs = of.map(f).filter((x): x is number => x !== undefined);
    return `${name} ${q(xs, 0.5)}/${q(xs, 0.95)}/${q(xs, 0.99)}`;
  };
  const less = (a: number | undefined, b: number | undefined): number | undefined => (a === undefined || b === undefined ? undefined : a - b);
  return `${of.length} first pieces, ms p50/p95/p99: ${[leg('on the page', (w) => w.page - w.send), leg('to its command', (w) => less(w.command, w.send)), leg('to the host\'s piece', (w) => less(w.first, w.command)), leg('waiting for a batch', (w) => less(w.up, w.first)), leg('the batch', (w) => less(w.taken, w.up)), leg('to the page', (w) => less(w.page, w.taken))].join('; ')}`;
}

/** The shared host's line held by a scripted host, and a chat open for each of the bench's people. */
export interface Chats {
  /** One door for each person, in the order they were given. */
  readonly doors: readonly ChatDoor[];
  close(): Promise<void>;
}

/** Calls the hub's API as a person its proxy signed in. */
async function as<T>(hub: string, email: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${hub}/api/v1${path}`, { method, headers: { 'x-forwarded-user': email, 'x-forwarded-email': email, origin: hub, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${email} ${method} ${path}: ${res.status} ${text.slice(0, 200)}`);
  return JSON.parse(text) as T;
}

/** Turns the shared host on as the lead, its Platform admin in this copy of the hub. */
async function turnOn(hub: BenchHub, db: Db, lead: string): Promise<void> {
  await db.query("update users set system_role = 'platform' where lower(email) = $1", [lead.toLowerCase()]);
  const { text } = await as<{ text: string }>(hub.url, lead, 'GET', '/text/read?address=sprout');
  if (/^\s*shared: true$/m.test(text)) return;
  const on = text.replace(/^(\s*)shared: false$/m, '$1shared: true');
  if (on === text) throw new Error(`Sprout's settings name no shared host to turn on:\n${text.slice(0, 400)}`);
  const saved = await as<{ results: { status: string; message?: string }[] }>(hub.url, lead, 'POST', '/text/write', { writes: [{ address: 'sprout', text: on }] });
  if (saved.results[0]?.status !== 'saved') throw new Error(`the shared host did not turn on: ${JSON.stringify(saved.results[0])}`);
}

/** The name the hub knows its runtime's own agent by. */
function runtimeName(hub: BenchHub): string {
  const runner = hub.env['JOB_RUNNER'];
  if (!runner) throw new Error('the hub names no runtime (JOB_RUNNER), so nothing may hold the shared host\'s line');
  return (JSON.parse(runner) as { reader?: string }).reader ?? 'Graft';
}

/**
 * How hard this bench's own process worked while the chats ran: the bench
 * reads every page's stream and plays the host, so a time is the hub's only
 * while the bench keeps up. Answers its share of a core and the longest its
 * own work held up a timer.
 */
function ownLoad(): () => string {
  const cpu = process.cpuUsage();
  const t0 = performance.now();
  let last = t0;
  let late = 0;
  const tick = setInterval(() => {
    const now = performance.now();
    late = Math.max(late, now - last - LAG_TICK_MS);
    last = now;
  }, LAG_TICK_MS);
  return () => {
    clearInterval(tick);
    const used = process.cpuUsage(cpu);
    const share = (used.user + used.system) / 1000 / (performance.now() - t0);
    return `the bench's own process used ${Math.round(share * 100)}% of a core, and its work held a timer up by ${Math.round(late)} ms at most`;
  };
}
const LAG_TICK_MS = 50;

/** Holds the line, and opens a chat for each person on the shared host, with its page's stream. */
export async function openChats(hub: BenchHub, lead: string, people: readonly string[], log: (line: string) => void): Promise<Chats> {
  if (!hub.databaseUrl || !hub.env['JOB_RUNNER']) throw new Error('chats need a hub this bench started: its database, and a runtime named');
  const db = connectPostgres(hub.databaseUrl, silentLogger, { max: 2 });
  const done = new AbortController();
  let held: Promise<unknown> = Promise.resolve();
  try {
    await turnOn(hub, db, lead);
    const { token } = await as<{ token: string }>(hub.url, lead, 'POST', '/tokens', { name: 'bench runtime', kind: 'automation', workspace: '*', role: 'author', agent: runtimeName(hub) });
    held = holdLine({ urls: hub.urls, token, start: () => new ReferenceHost({ person: '', pieceMs: PIECE_MS }).open(), signal: done.signal, log });
    const doors: ChatDoor[] = [];
    for (const [i, email] of people.entries()) {
      const rows = await db.query<{ id: string; org_id: string }>('select id, org_id from users where lower(email) = $1', [email.toLowerCase()]);
      const user = rows[0];
      if (!user) throw new Error(`${email} has no row in the hub`);
      const row = await createConversation(db, { orgId: user.org_id, userId: user.id }, 'scripted', SHARED_HOST);
      doors.push(new ChatDoor(hub.urls[i % hub.urls.length]!, email, hub.url, row.id, done.signal));
    }
    const own = ownLoad();
    log(`chats: ${doors.length} open on the shared host, a scripted host on its line; a piece every ${PIECE_MS} ms, ${READ_MS / 1000} s to read and write between messages (made up)`);
    return {
      doors,
      async close() {
        log(`chats: ${own()}`);
        log(`chats: ${legsLine()}`);
        log(`chats: a message that opens its chat on the host: ${legsLine(walked.filter((w) => w.commands[0]?.do !== 'send'))}`);
        log(`chats: a message to a chat open on the host: ${legsLine(walked.filter((w) => w.commands[0]?.do === 'send'))}`);
        const shapes = new Map<string, number>();
        for (const w of walked) shapes.set(w.commands.map((c) => c.do).join(','), (shapes.get(w.commands.map((c) => c.do).join(',')) ?? 0) + 1);
        log(`chats: commands before the first piece: ${[...shapes].map(([k, n]) => `${k} ×${n}`).join('; ')}`);
        done.abort();
        await held;
        await db.close();
      },
    };
  } catch (err) {
    done.abort();
    await held;
    await db.close();
    throw err;
  }
}
