/**
 * The item feed with no line to wait in (VAN-3120). A write waits only on
 * the items it changes: it locks each item's row as it reads it, and its
 * state is written only over the version it read. Positions come from one
 * sequence, so two writes can commit out of order; a feed reader therefore
 * reads up to the oldest write still open, and no further, and never finds
 * an event before a position it has passed (VAN-3006).
 *
 * A write marks where it starts with a lock no other write takes: a
 * position drawn from the same sequence, held until the write ends. A
 * reader reads the sequence first and the marks after, so a write whose
 * mark it missed draws its positions past the reader's bound.
 */
import { once } from '../load/loader.ts';
import type { Db } from '../db/db.ts';

/** Sets a mark apart from the hub's other advisory locks, which are 32-bit hashes. */
const TAG = 2n ** 62n;
/**
 * A mark's high word is at least this and below MARK_HIGH_END. A lock on
 * any other 64-bit key, the hub's or another app's on the same server,
 * may fall anywhere, so the bound reads only marks in its own database
 * with a high word in this range, where the shift below cannot overflow.
 */
const TAG_HIGH = 2 ** 30;
const MARK_HIGH_END = 2 ** 31;
const SEQUENCE = 'item_events_position_seq';

/** The transactions that have marked where they start, so a write of many events marks once. */
const marked = new WeakSet<Db>();

/** Marks where this transaction's events start; every insert into the event log comes after it. */
export async function openWrite(tx: Db): Promise<void> {
  if (marked.has(tx)) return;
  await tx.query(`select pg_advisory_xact_lock_shared($1::bigint + nextval('${SEQUENCE}'))`, [TAG.toString()]);
  marked.add(tx);
}

const DRAWN = `select (case when is_called then last_value else last_value - 1 end) as n from ${SEQUENCE}`;

/**
 * The last position a feed reader may read: before the oldest write still
 * open, and no further than any position drawn so far. Read it from the
 * primary, before the events, in a statement of its own. The marks are
 * read against the position drawn, so Postgres reads the sequence first.
 */
export async function feedBound(db: Db, drawnAlready?: number): Promise<number> {
  const drawn = drawnAlready === undefined ? DRAWN : 'select $4::bigint as n';
  const rows = await db.query<{ n: string }>(
    `with drawn as materialized (${drawn})
     select least(d.n, (select min(((classid::text::bigint << 32) | objid::text::bigint) - $1::bigint) - 1 from pg_locks
       where d.n is not null and locktype = 'advisory' and objsubid = 1 and database = (select oid from pg_database where datname = current_database())
         and classid::text::bigint >= $2 and classid::text::bigint < $3))::text as n from drawn d`,
    [TAG.toString(), TAG_HIGH, MARK_HIGH_END, ...(drawnAlready === undefined ? [] : [drawnAlready])],
  );
  return Number(rows[0]?.n ?? 0);
}

/** The last feed position drawn, committed or not: it moves with every event written, so a reader that saw it stand still knows nothing new was written. */
export async function lastDrawn(db: Db): Promise<number> {
  const drawn = await db.query<{ n: string }>(`select n::text from (${DRAWN}) d`);
  return Number(drawn[0]?.n ?? 0);
}

/**
 * An organization's last event a reader may have read: a mark that moves
 * whenever what the organization's feed shows does, even when an older
 * write commits after a newer one.
 */
export async function feedHead(db: Db, orgId: string): Promise<number> {
  return once(`feed-head\n${orgId}`, ['item_events'], async () => {
    const bound = await feedBound(db);
    const row = await db.query<{ n: string | null }>('select max(position)::text as n from item_events where org_id = $1 and position <= $2', [orgId, bound]);
    return Number(row[0]?.n ?? 0);
  });
}

/** Locks these items' rows in one order, so two writes of several items never wait on each other in a ring. */
export async function lockItems(tx: Db, ids: readonly string[]): Promise<void> {
  if (ids.length > 1) await tx.query('select id from item_rows where id = any($1::text[]) order by id for update', [[...ids]]);
}

/**
 * Holds one subject for the rest of the transaction: a write that files
 * at most one open item on a subject reads whether one is open while it
 * holds it, so two such writes never both file.
 */
export async function holdSubject(tx: Db, ...parts: readonly string[]): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtext('vantage.subject.' || $1))", [JSON.stringify(parts)]);
}

/** Another write changed the item after this one read it. */
export class VersionConflict extends Error {
  constructor(readonly itemId: string) {
    super(`item ${itemId} changed while this write ran`);
  }
}

/** A deadlock between two writes of several items, a serialization failure, a key another write took first, or a changed version: read again and try again. */
export function triesAgain(err: unknown): boolean {
  if (err instanceof VersionConflict) return true;
  const code = (err as { code?: string }).code;
  return code === '40P01' || code === '40001' || code === '23505';
}

const TRIES = 5;

/**
 * Runs one item write in its own transaction, again from the start when it
 * lost a race to another write. It reads its items again, so a key the
 * other write took first answers as a repeat.
 */
export async function itemTransaction<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  for (let tried = 1; ; tried++) {
    try {
      return await db.transaction(fn);
    } catch (err) {
      if (tried >= TRIES || !triesAgain(err)) throw err;
      // Apart, so two writes that met do not meet again in step.
      await new Promise((r) => setTimeout(r, Math.random() * 10 * tried));
    }
  }
}
