/**
 * The worker's passes that follow the hub's changes (VAN-3123 point 7),
 * apart from the job loop, so a page hears of a change within a second
 * however long a job runs. Each rests (rest.ts) until the work channel
 * says what it follows moved (db/tell.ts), until its next due time, or
 * until its slow safety pass:
 *
 * - the fold reads the feed into the read models, the feed's teller
 *   first, when an item event is written;
 * - the facts pass works out the kept facts a change off the feed reached,
 *   when a table they read is written or a fold moved, and each row whose
 *   clock ran out, when it runs out (tracking/item-facts.ts);
 * - the cells pass works out the program read's kept parts of each space
 *   the facts pass marked, or a change to the scope tree or a space's place,
 *   and every space again when the day turns (program/cells.ts);
 * - the counts pass recounts the days the feed's new events fall on, which
 *   Analytics reads (analytics/count.ts);
 * - the Desk builder builds the people a fold or a write wanted, a row
 *   whose time came, and reads each organization's sources off the feed
 *   when one of them is written;
 * - the copy of each person's day is read again when a day is wanted and
 *   as each copy comes due (VAN-3192);
 * - each person's friction score is kept after a Desk is built, a journal
 *   turn is written, or the day turns (VAN-3196);
 * - the questions a rule takes off an Inbox settle for what the feed
 *   moved, and once a day for everything (ask-settle.ts);
 * - the copy of what the Health room shows is worked out again when one
 *   is wanted and as each comes due (load/kept.ts);
 * - what waits on a person's file store is done as each asks for it: an
 *   Undo, a file another tool saved, a deck's copy (files/acts.ts);
 * - people's file names are read again as each list comes due, apart from
 *   those, so a long first reading holds no Undo up (files/refresh.ts);
 * - what people did earns them badges, once a write says someone acted
 *   (badges/pass.ts).
 */
import type { AppContext } from '../context.ts';
import type { Logger } from '../log.ts';
import type { Moved } from '../db/tell.ts';
import { dayStart } from '../day.ts';
import { FOLD_MS, foldPass, type Named } from '../models/model.ts';
import { MODELS } from '../models/models.ts';
import { buildDesks, deskDue, markMoved, MARKS_MS } from '../models/desk.ts';
import { COPY_MS, copyDue, refreshCopies } from '../day/refresh.ts';
import { SCORE_MS, scorePass } from '../friction/days.ts';
import { topsPass } from '../friction/tops.ts';
import { fillStarts } from '../friction/point-watch.ts';
import { keepWatched } from '../friction/watched.ts';
import { settleAsks, settledText, settleMoved, type Settled } from '../tracking/ask-settle.ts';
import { loadCopyDue, refreshLoadCopies } from '../load/kept.ts';
import { factsPass } from '../tracking/item-facts.ts';
import { cellsPass } from '../program/cells.ts';
import { COUNTS_GAP_MS, countPass } from '../analytics/count.ts';
import { ACTS_MS, fileActs, fileActsDue } from '../files/acts.ts';
import { LISTS_MS, listsDue, refreshLists } from '../files/refresh.ts';
import { BADGES_MS, badgePass } from '../badges/pass.ts';
import { Pass, type Clock } from './rest.ts';

/** The slow safety passes: the most a lost notice costs each pass. */
export const FOLD_SAFETY_MS = 60_000;
const FACTS_SAFETY_MS = 60_000;
const CELLS_SAFETY_MS = 60_000;
const COUNTS_SAFETY_MS = 5 * 60_000;
const BUILD_SAFETY_MS = 5 * 60_000;
const COPY_SAFETY_MS = 5 * 60_000;
const SCORE_SAFETY_MS = 6 * 3_600_000;
const HEALTH_SAFETY_MS = 5 * 60_000;
const FILES_SAFETY_MS = 5 * 60_000;
const BADGES_SAFETY_MS = 10 * 60_000;
/** The least time between two passes over the Health room's copies. */
const HEALTH_GAP_MS = 1_000;
/** The least time between two passes over the questions the feed moved. */
const ASKS_GAP_MS = 30_000;
/** How often the question pass reads everything, the net under what the feed cannot name. */
const ASKS_WHOLE_MS = 24 * 3_600_000;

export interface Followers {
  start(): void;
  stop(): Promise<void>;
  /** The passes that run now, for a test that moves the clock by hand. */
  idle(): Promise<void>;
  /** A notice on the work channel named what moved. */
  heard(moved: Moved): void;
  /** Every pass, now: a subscription came back, and what it missed is read. */
  all(): void;
}

/** The passes, on the worker's clock; `moved` hears that the feed moved, for what the job loop follows of it. */
export function followers(ctx: AppContext, clock: Clock, log: Logger, named: Named, moved: () => void): Followers {
  const failed = (what: string) => (err: unknown) => log.warn(what, { error: err as Error });
  /** A wait the database answered, as a time on the worker's clock, so the two clocks never need to agree. */
  const after = (wait: number | undefined): number | undefined => (wait === undefined ? undefined : clock.now() + Math.max(0, wait));
  const foldOnce = foldPass(ctx.db, MODELS, log, named);
  let marksAsked = true;
  let lastMarks = -Infinity;
  let lastWhole = clock.now();

  const fold: Pass = new Pass({
    clock,
    gapMs: FOLD_MS,
    safetyMs: FOLD_SAFETY_MS,
    failed: failed('model.fold.pass_failed'),
    run: async () => {
      if ((await foldOnce()) > 0) {
        facts.wake();
        counts.wake();
        build.wake();
        asks.wake();
        badges.wake();
        moved();
      }
      return undefined;
    },
  });
  const facts: Pass = new Pass({
    clock,
    gapMs: FOLD_MS,
    safetyMs: FACTS_SAFETY_MS,
    failed: failed('facts.pass.failed'),
    run: async () => {
      const r = await named('facts', () => factsPass(ctx.db));
      if (r.rows) cells.wake();
      return r.more ? clock.now() : r.due ? after(r.due.getTime() - Date.now()) : undefined;
    },
  });
  const cells: Pass = new Pass({
    clock,
    gapMs: FOLD_MS,
    safetyMs: CELLS_SAFETY_MS,
    failed: failed('cells.pass.failed'),
    run: async () => {
      const r = await named('program cells', () => cellsPass(ctx.db));
      // The day's turn works every space out again.
      return r.more ? clock.now() : dayStart(dayStart(clock.now()).getTime() + 36 * 3_600_000).getTime();
    },
  });
  const counts: Pass = new Pass({
    clock,
    gapMs: COUNTS_GAP_MS,
    safetyMs: COUNTS_SAFETY_MS,
    failed: failed('counts.pass.failed'),
    run: async () => (await named('work counts', () => countPass(ctx.db)), undefined),
  });
  const build: Pass = new Pass({
    clock,
    gapMs: FOLD_MS,
    safetyMs: BUILD_SAFETY_MS,
    failed: failed('desk.build.pass_failed'),
    run: async () => {
      if (marksAsked || clock.now() - lastMarks >= BUILD_SAFETY_MS) {
        marksAsked = false;
        lastMarks = clock.now();
        await named('desk marks', () => markMoved(ctx.db));
      }
      const built = await named('desk build', () => buildDesks(ctx, log));
      if (!built) return after(await named('desk build', () => deskDue(ctx.db)));
      score.wake();
      // It built some: it looks again, and a pass that builds none reads when the next is due.
      return clock.now();
    },
  });
  const copy = new Pass({
    clock,
    gapMs: COPY_MS,
    safetyMs: COPY_SAFETY_MS,
    failed: failed('day.copy.pass.failed'),
    run: () => named('day copies', async () => (await refreshCopies(ctx), after(await copyDue(ctx, clock.now())))),
  });
  const score: Pass = new Pass({
    clock,
    gapMs: SCORE_MS,
    safetyMs: SCORE_SAFETY_MS,
    failed: failed('friction.pass.failed'),
    run: async () => {
      await named('friction scores', () => scorePass(ctx.db, log));
      await named('watch list', () => keepWatched(ctx));
      await named('friction starts', () => fillStarts(ctx.db));
      await named('friction tops', () => topsPass(ctx.db, log));
      return dayStart(dayStart(clock.now()).getTime() + 36 * 3_600_000).getTime();
    },
  });
  const asks: Pass = new Pass({
    clock,
    gapMs: ASKS_GAP_MS,
    safetyMs: ASKS_WHOLE_MS,
    failed: failed('asks.pass.failed'),
    run: async () => {
      let settled: Settled | undefined;
      if (clock.now() - lastWhole >= ASKS_WHOLE_MS) {
        lastWhole = clock.now();
        settled = await named('asks', () => settleAsks(ctx));
      } else settled = await named('asks', () => settleMoved(ctx));
      if (settled && Object.values(settled).some((v) => v.acted || v.told)) log.info('asks.settled', { asks: settledText(settled) });
      return lastWhole + ASKS_WHOLE_MS;
    },
  });
  const health: Pass = new Pass({
    clock,
    gapMs: HEALTH_GAP_MS,
    safetyMs: HEALTH_SAFETY_MS,
    failed: failed('load.copy.pass_failed'),
    // It kept some: it looks again, and a pass that keeps none reads when the next is due.
    run: () => named('load copies', async () => ((await refreshLoadCopies(ctx)) ? clock.now() : after(await loadCopyDue(ctx)))),
  });
  const acts = new Pass({
    clock,
    gapMs: ACTS_MS,
    safetyMs: FILES_SAFETY_MS,
    failed: failed('files.acts.pass_failed'),
    // It acted for someone: it looks again at once.
    run: () => named('file acts', async () => ((await fileActs(ctx)) ? clock.now() : after(await fileActsDue(ctx)))),
  });
  const lists = new Pass({
    clock,
    gapMs: LISTS_MS,
    safetyMs: FILES_SAFETY_MS,
    failed: failed('files.lists.pass_failed'),
    run: () => named('file lists', async () => (await refreshLists(ctx), after(await listsDue(ctx)))),
  });
  const badges = new Pass({
    clock,
    gapMs: BADGES_MS,
    safetyMs: BADGES_SAFETY_MS,
    failed: failed('badges.pass.failed'),
    // People still wait: it looks again as soon as its gap allows.
    run: () => named('badges', async () => ((await badgePass(ctx, log)) ? clock.now() : undefined)),
  });
  const passes = [fold, facts, cells, counts, build, copy, score, asks, health, acts, lists, badges];

  return {
    start: () => passes.forEach((p) => p.start()),
    stop: async () => void (await Promise.all(passes.map((p) => p.stop()))),
    idle: async () => void (await Promise.all(passes.map((p) => p.idle()))),
    heard(what) {
      if (what === 'feed') fold.wake();
      else if (what === 'facts') facts.wake();
      else if (what === 'cells') cells.wake();
      else if (what === 'wanted') build.wake();
      else if (what === 'marks') {
        marksAsked = true;
        build.soon(lastMarks + MARKS_MS);
      } else if (what === 'copy') copy.wake();
      else if (what === 'score') score.wake();
      else if (what === 'health') health.wake();
      else if (what === 'badges') badges.wake();
      else if (what === 'drive') {
        acts.wake();
        lists.wake();
      }
    },
    all: () => {
      marksAsked = true;
      passes.forEach((p) => p.wake());
    },
  };
}
