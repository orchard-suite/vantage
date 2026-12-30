/**
 * One loader for each request (VAN-3123): code asks for a thing by its id,
 * or asks which spaces the reader may open, and the loader answers each
 * ask once a request. Asks by id made in the same turn of the event loop
 * are gathered and sent as one statement for each kind. Each ask names the
 * tables it reads; a write the request makes to one of them forgets it, so
 * a read after a write reads again, and a transaction that rolls back
 * forgets them again, since what it wrote is gone. A write whose tables
 * cannot be told forgets everything. Outside a request, every ask reads.
 */
import { currentWork } from './work.ts';

interface Kept {
  readonly answer: Promise<unknown>;
  readonly reads: readonly string[];
}

export class Loader {
  private readonly kept = new Map<string, Kept>();
  private readonly waiting = new Map<string, { readonly ids: Set<string>; readonly answer: Promise<ReadonlyMap<string, unknown>> }>();
  /** The tables the request wrote, or every table when a write's could not be told. */
  private written: Set<string> | 'all' = new Set();

  /** The answer to one ask, read the first time it is asked in this request. */
  once<T>(key: string, reads: readonly string[], read: () => Promise<T>): Promise<T> {
    const kept = this.kept.get(key);
    if (kept) return kept.answer as Promise<T>;
    const answer = read();
    this.kept.set(key, { answer, reads });
    // A read that failed is asked again next time.
    answer.catch(() => this.kept.get(key)?.answer === answer && this.kept.delete(key));
    return answer;
  }

  /** One thing of a kind by its id; the ids asked in this turn are read in one statement. */
  byId<T>(kind: string, id: string, reads: readonly string[], readMany: (ids: readonly string[]) => Promise<ReadonlyMap<string, T>>): Promise<T | undefined> {
    return this.once(`${kind}\n${id}`, reads, async () => {
      let batch = this.waiting.get(kind);
      if (!batch) {
        const ids = new Set<string>();
        // The statement goes after this turn, so every ask made in it joins the batch.
        const answer = Promise.resolve().then(() => {
          this.waiting.delete(kind);
          return readMany([...ids]);
        });
        batch = { ids, answer };
        this.waiting.set(kind, batch);
      }
      batch.ids.add(id);
      return (await batch.answer).get(id) as T | undefined;
    });
  }

  /** Forgets the asks that read any of these tables; with none named, every ask. */
  forget(tables?: ReadonlySet<string>): void {
    if (!tables) this.written = 'all';
    else if (this.written !== 'all') for (const t of tables) this.written.add(t);
    if (!tables) {
      this.kept.clear();
      this.waiting.clear();
      return;
    }
    for (const [key, kept] of this.kept) if (kept.reads.some((t) => tables.has(t))) this.kept.delete(key);
  }

  /** Whether the request wrote any of these tables, even in a transaction that rolled back. */
  wrote(tables: readonly string[]): boolean {
    const w = this.written;
    return w === 'all' || tables.some((t) => w.has(t));
  }
}

/** Asked once a request; outside a request it reads each time. `reads` names every table the read reads. */
export function once<T>(key: string, reads: readonly string[], read: () => Promise<T>): Promise<T> {
  const loader = currentWork()?.loader;
  return loader ? loader.once(key, reads, read) : read();
}

/** A thing by its id, gathered with the request's other asks of its kind; outside a request it reads that one alone. */
export async function byId<T>(kind: string, id: string, reads: readonly string[], readMany: (ids: readonly string[]) => Promise<ReadonlyMap<string, T>>): Promise<T | undefined> {
  const loader = currentWork()?.loader;
  return loader ? loader.byId(kind, id, reads, readMany) : (await readMany([id])).get(id);
}

/** Several things of a kind by their ids, gathered as byId gathers them; outside a request, in one statement for them all. */
export async function byIds<T>(kind: string, ids: readonly string[], reads: readonly string[], readMany: (ids: readonly string[]) => Promise<ReadonlyMap<string, T>>): Promise<Map<string, T>> {
  const unique = [...new Set(ids)];
  if (!currentWork()?.loader) return unique.length ? new Map(await readMany(unique)) : new Map();
  const found = await Promise.all(unique.map((id) => byId(kind, id, reads, readMany)));
  return new Map(unique.flatMap((id, i) => (found[i] === undefined ? [] : [[id, found[i]!] as const])));
}

/** A statement that can change what a loader kept. */
const WRITES = /^\s*(insert|update|delete|merge|truncate|alter|create|drop|grant|revoke|lock)\b|^\s*with\b[\s\S]*\b(insert|update|delete)\b/i;
/** A statement that changes rows, and the table it changes. */
const WRITTEN = /\b(?:insert\s+into|update|delete\s+from|merge\s+into|truncate(?:\s+table)?)\s+(?:only\s+)?"?([a-z_][a-z0-9_]*)/gi;
/** Statements whose shape changes what any read means: every ask is forgotten. */
const RESHAPES = /^\s*(alter|create|drop|grant|revoke|lock)\b/i;

/** The tables a write statement changes; undefined when it cannot be told. */
export function writtenTables(text: string): ReadonlySet<string> | undefined {
  if (RESHAPES.test(text)) return undefined;
  const tables = new Set([...text.matchAll(WRITTEN)].map((m) => m[1]!.toLowerCase()));
  return tables.size ? tables : undefined;
}

/** What a statement could change: nothing for a read, the tables it writes, or every ask when they cannot be told. */
export type Change = ReadonlySet<string> | 'all' | undefined;

export function changeOf(text: string): Change {
  return WRITES.test(text) ? (writtenTables(text) ?? 'all') : undefined;
}

/** Forgets the asks a statement could change; called for every statement the hub sends. */
export function seen(text: string): Change {
  const change = changeOf(text);
  if (change) forgetChange(change);
  return change;
}

/** Forgets the asks a change could reach: a transaction rolled back, and what it wrote is gone. */
export function forgetChange(change: Exclude<Change, undefined>): void {
  currentWork()?.loader?.forget(change === 'all' ? undefined : change);
}
