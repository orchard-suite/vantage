/**
 * The one database interface the hub codes against. Postgres, at
 * runtime and in tests, and PGlite, in the evals, both implement it; nothing else touches a driver.
 */
export type Row = Record<string, unknown>;

export interface Db {
  query<T extends object = Row>(text: string, params?: readonly unknown[]): Promise<T[]>;
  /** Runs a script of several statements with no parameters (migrations). */
  exec(text: string): Promise<void>;
  /** Runs `fn` in one transaction; the Db it receives is bound to that transaction. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  /**
   * Subscribes to a NOTIFY channel; resolves to the unsubscribe function.
   * A notice sent while the subscription was down is lost, so `again` is
   * called each time it comes back after a drop, for the listener to
   * read what it missed.
   */
  listen(channel: string, handler: (payload: string) => void, again?: () => void): Promise<() => Promise<void>>;
  /**
   * Tells the channel's listeners. Inside a transaction the notice waits
   * for the commit and goes out after it, with the transaction's other
   * notices, each once, in one statement; a rollback drops it. No
   * transaction sends a notice itself (VAN-3120): a commit that sends one
   * holds a lock across the whole server.
   */
  notify(channel: string, payload: string): Promise<void>;
  /**
   * Tells the channel's listeners that something moved (db/tell.ts): once
   * the transaction commits, at most once in `TELL_MS` from this process,
   * and the caller never waits. A write tells what its statements wrote
   * by itself; this is for a change the tables cannot name.
   */
  tell(channel: string, payload?: string): void;
  close(): Promise<void>;
  /** It reads a copy of the database that may lag the main one; a transaction's is its database's. */
  readonly copy?: boolean;
}

/** The notices a transaction made, each channel and payload once, in the order first made. */
export class Notices {
  private readonly held = new Map<string, readonly [string, string]>();
  add(channel: string, payload: string): void {
    const key = `${channel}\n${payload}`;
    if (!this.held.has(key)) this.held.set(key, [channel, payload]);
  }
  get size(): number {
    return this.held.size;
  }
  /** Sends them all in one statement, outside any transaction. */
  async send(query: (text: string, params: readonly unknown[]) => Promise<unknown>): Promise<void> {
    if (!this.held.size) return;
    const all = [...this.held.values()];
    this.held.clear();
    await query('select pg_notify(n.c, n.p) from unnest($1::text[], $2::text[]) as n(c, p)', [all.map((n) => n[0]), all.map((n) => n[1])]);
  }
}

/** Returns the first row or throws; for queries that must match. */
export async function one<T extends object>(db: Db, text: string, params: readonly unknown[] = []): Promise<T> {
  const rows = await db.query<T>(text, params);
  const row = rows[0];
  if (!row) throw new Error(`query returned no rows: ${text.slice(0, 80)}`);
  return row;
}

export async function maybe<T extends object>(db: Db, text: string, params: readonly unknown[] = []): Promise<T | undefined> {
  return (await db.query<T>(text, params))[0];
}

/** Text a person typed, safe inside an ILIKE pattern: its own backslashes, percent signs, and underscores match only themselves. */
export function likeText(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * JSON text as the database can keep it. Postgres holds the character
 * U+0000 in no `text` and no `jsonb`, and keeps half of a surrogate pair
 * in no `jsonb`; it refuses the whole statement that carries either. Each
 * one written as an escape becomes U+FFFD, the mark for a character that
 * could not be kept, so text from outside (a tool's output, a file's
 * bytes, a string cut in the middle of a character) is stored and never
 * stops the write it came in. A whole pair is left as it stands.
 */
export function keepable(json: string): string {
  if (!/\\u(?:0000|[dD][89a-fA-F])/.test(json)) return json;
  // Where the last escape kept was the first half of a pair: its second half must start there.
  let pairAt = -1;
  return json.replace(/\\(?:u([0-9a-fA-F]{4})|[^])/g, (escape: string, hex: string | undefined, at: number) => {
    if (hex === undefined) return escape;
    const code = Number.parseInt(hex, 16);
    if (code === 0) return '\\ufffd';
    if (code >= 0xd800 && code <= 0xdbff) {
      if (!/^\\u[dD][c-fC-F][0-9a-fA-F]{2}/.test(json.slice(at + 6, at + 12))) return '\\ufffd';
      pairAt = at + 6;
      return escape;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return pairAt === at ? escape : '\\ufffd';
    return escape;
  });
}

/** Channel names stay short, lower case (LISTEN folds identifiers), and safe. */
export function channelName(prefix: string, id: string): string {
  return `${prefix}_${id.replace(/[^a-zA-Z0-9_]/g, '_')}`.toLowerCase().slice(0, 63);
}
