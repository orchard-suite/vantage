/**
 * Read models (VAN-3123): a table a worker keeps from the item feed, so a
 * page reads rows and never counts. A model names its rows' shape, folds
 * one stretch of the feed into them, and can throw them away and build
 * them again. Each keeps one bookmark; a worker moves it only from where it
 * read it, inside the transaction that folds the stretch, so one worker
 * folds each stretch however many run, and a stretch of many changes to one
 * thing is folded once.
 */
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { feedBound, lastDrawn } from '../tracking/feed.ts';

export interface Model {
  readonly name: string;
  /** The shape of its rows: a model whose version moved is built again. */
  readonly version: number;
  /** The most events one fold takes, when one of them costs more than most; `STRETCH` without it. */
  readonly stretch?: number;
  /** A model whose rows this one's fold reads: it folds only as far as that one has. */
  readonly after?: Pick<Model, 'name' | 'version'>;
  /** Folds the events after `from`, up to and with `to`, into its rows, in the transaction that moves its bookmark. */
  fold(tx: Db, from: number, to: number, log?: Logger): Promise<void>;
  /** Throws its rows away and builds them again; the bookmark then stands at `at`, so the next fold starts after it. */
  rebuild(tx: Db, at: number): Promise<void>;
}

/** Events folded in one pass; a longer stretch is folded over the next passes. */
export const STRETCH = 5_000;
/** How often a worker folds the feed, so a page sees a change within a second. */
export const FOLD_MS = 250;

interface Mark {
  readonly position: string;
  readonly version: number;
}

/** Builds the model again when it has no bookmark or its rows' shape moved; answers whether it did. */
async function rebuildIfMoved(db: Db, model: Model, mark: Mark | undefined, log?: Logger): Promise<boolean> {
  if (mark && mark.version === model.version) return false;
  const at = await feedBound(db);
  await db.transaction(async (tx) => {
    await tx.query('insert into feed_bookmarks (name, position, version) values ($1, $2, -1) on conflict do nothing', [model.name, at]);
    // One worker builds it; another that waited finds it built.
    const held = (await tx.query<Mark>('select position, version from feed_bookmarks where name = $1 for update', [model.name]))[0];
    if (held?.version === model.version) return;
    await model.rebuild(tx, at);
    await tx.query('update feed_bookmarks set position = $2, version = $3 where name = $1', [model.name, at, model.version]);
    log?.info('model.rebuilt', { model: model.name, version: model.version, at });
  });
  return true;
}

/** One model's bookmark and the feed's bound, read once for a whole pass. */
interface Seen {
  readonly mark: Mark | undefined;
  readonly bound: number;
}

/** How far a model has folded, 0 while its rows are of another shape. */
async function reachOf(db: Db, model: Pick<Model, 'name' | 'version'>): Promise<number> {
  return Number((await db.query<{ position: string }>('select position from feed_bookmarks where name = $1 and version = $2', [model.name, model.version]))[0]?.position ?? 0);
}

/** One pass of one model: answers how many positions it folded, 0 when another worker folded that stretch or none was new. */
export async function follow(db: Db, model: Model, log?: Logger, seen?: Seen): Promise<number> {
  const mark = seen ? seen.mark : (await db.query<Mark>('select position, version from feed_bookmarks where name = $1', [model.name]))[0];
  if (await rebuildIfMoved(db, model, mark, log)) return 0;
  const drawn = seen?.bound ?? (await feedBound(db));
  const bound = model.after ? Math.min(drawn, await reachOf(db, model.after)) : drawn;
  const from = Number(mark!.position);
  const to = Math.min(bound, from + (model.stretch ?? STRETCH));
  if (to <= from) return 0;
  return db.transaction(async (tx) => {
    // Only the worker that moves the bookmark from where it read it folds this stretch.
    const moved = await tx.query('update feed_bookmarks set position = $3 where name = $1 and position = $2 and version = $4 returning name', [model.name, from, to, model.version]);
    if (!moved.length) return 0;
    await model.fold(tx, from, to, log);
    log?.debug('model.folded', { model: model.name, from, to });
    return to - from;
  });
}

/** Runs a pass under a name of its own in the load ledger (VAN-3107); the worker gives the hub's. */
export type Named = <T>(name: string, fn: () => Promise<T>) => Promise<T>;

/**
 * A worker's fold pass over every model: the feed's bound and every
 * bookmark read once, and only a model behind it folded. When the last
 * pass left every model at the last position drawn, and none was drawn
 * since, nothing can be new, and the pass reads one number and ends.
 */
export function foldPass(db: Db, models: readonly Model[], log?: Logger, named: Named = (_name, fn) => fn()): () => Promise<number> {
  let quietAt: number | undefined;
  return async () => {
    const read = await named('fold', async () => {
      const drawn = await lastDrawn(db);
      if (drawn === quietAt) return undefined;
      const bound = await feedBound(db, drawn);
      return { drawn, bound, marks: new Map((await db.query<Mark & { name: string }>('select name, position, version from feed_bookmarks where name = any($1::text[])', [models.map((m) => m.name)])).map((m) => [m.name, m])) };
    });
    if (!read) return 0;
    const { drawn, bound, marks } = read;
    let moved = 0;
    let caughtUp = bound === drawn;
    for (const model of models) {
      const mark = marks.get(model.name);
      if (mark && mark.version === model.version && Number(mark.position) >= bound) continue;
      try {
        const n = await named(`fold ${model.name}`, () => follow(db, model, log, { mark, bound }));
        moved += n;
        // Caught up only when this pass took it to the bound itself; a rebuild or another worker's stretch is read again next pass.
        if (!mark || mark.version !== model.version || Number(mark.position) + n < bound) caughtUp = false;
      } catch (err) {
        caughtUp = false;
        log?.warn('model.fold.failed', { model: model.name, error: err as Error });
      }
    }
    quietAt = caughtUp ? drawn : undefined;
    return moved;
  };
}

/**
 * The log's events after a model's reach, as SQL on `column` (an event's
 * position): the stretch no worker folded yet. A read takes the model's
 * rows up to its reach and these events after it, so it is exact at once.
 * The reach is 0 while the model's rows are of another shape. The upper
 * bound is the log's last position given out, which every event already
 * written lies under: with both ends unknown when the statement is planned,
 * the planner reads the stretch by position, where a lower end alone has
 * it guess a third of the log and scan all of it.
 */
export const tailSql = (m: Pick<Model, 'name' | 'version'>, column: string): string =>
  `${column} > coalesce((select b.position from feed_bookmarks b where b.name = '${m.name}' and b.version = ${m.version}), 0) and ${column} <= (select last_value from item_events_position_seq)`;

/** Whether a model's rows are of its current shape, as SQL: rows of an older shape are read as none. */
export const keptSql = (m: Pick<Model, 'name' | 'version'>): string => `exists (select 1 from feed_bookmarks b where b.name = '${m.name}' and b.version = ${m.version})`;

/** Where a model's bookmark stands, or 0 when it has none yet. */
export async function positionOf(db: Db, name: string): Promise<number> {
  return Number((await db.query<{ position: string }>('select position from feed_bookmarks where name = $1', [name]))[0]?.position ?? 0);
}

export interface Lag {
  readonly model: string;
  readonly position: number;
  /** Positions on the feed it has not folded yet. */
  readonly behind: number;
  /** How long the oldest of them has waited, in seconds; 0 when it is caught up. */
  readonly seconds: number;
}

/** Each model's lag behind the feed: how many positions, and how old the oldest it has not folded is. */
export async function lags(db: Db, models: readonly Model[]): Promise<Lag[]> {
  const bound = await feedBound(db);
  return Promise.all(
    models.map(async (m) => {
      const position = await positionOf(db, m.name);
      if (position >= bound) return { model: m.name, position, behind: 0, seconds: 0 };
      const next = (await db.query<{ at: Date }>('select at from item_events where position > $1 and position <= $2 order by position limit 1', [position, bound]))[0];
      return { model: m.name, position, behind: bound - position, seconds: next ? Math.max(0, (Date.now() - next.at.getTime()) / 1000) : 0 };
    }),
  );
}

/** How long a read waits for a model to reach the reader's own write; one that shows a person a page waits less (desk/held.ts). */
export const CATCH_UP_MS = 3_000;
const CATCH_UP_STEP_MS = 40;

/** Waits until `reached` says yes, or the wait runs out; answers which. */
export async function waitFor(reached: () => Promise<boolean>, ms = CATCH_UP_MS): Promise<boolean> {
  const end = Date.now() + ms;
  for (;;) {
    if (await reached()) return true;
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, CATCH_UP_STEP_MS));
  }
}

/** Waits until the model has folded `position`; true at once when there is nothing to wait for. */
export async function reached(db: Db, name: string, position: number | undefined, ms = CATCH_UP_MS): Promise<boolean> {
  if (!position) return true;
  return waitFor(async () => (await positionOf(db, name)) >= position, ms);
}
