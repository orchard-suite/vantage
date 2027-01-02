/**
 * What the worker keeps up for Sprout, beside its jobs: each person's morning
 * read of their Desk (desk-read-run.ts), the studies of how people write
 * (voice/study-run.ts), the explanations of cards no
 * agent is there to write and the summaries of items people opened
 * (explain-run.ts), a finished sprint's screens held
 * against what was approved (review/check.ts), the reading of the titles a
 * hub holds while its judge is on (desk/title-pass.ts), the rewording
 * of what records' people said (decisions/said-words.ts), the judge of
 * friction points counted by judgment (friction/point-reads.ts), each person's
 * conversation list kept to what they use (tidy.ts), the turns a person
 * asked to have resumed once their allowance resets (resume.ts), the
 * quiet conversations summed up while that is cheap (quiet.ts), what admins
 * see of how Sprout works (watch/), and, as hosts go
 * quiet, which conversations wait on one (hosted-away.ts). Each is safe
 * on every copy of the worker at once.
 */
import type { AppContext } from '../context.ts';
import { deskReads } from './desk-read-run.ts';
import { reviewChecks } from '../review/check.ts';
import { explains } from './explain-run.ts';
import { cardPass } from '../desk/card-pass.ts';
import { titlePass } from '../desk/title-pass.ts';
import { saidWords } from '../decisions/said-words.ts';
import { tellAway } from './hosted-away.ts';
import { tidyConversations } from './tidy.ts';
import { resumeDue } from './resume.ts';
import { compactQuiet } from './quiet.ts';
import { advance } from './hosted.ts';
import { forgetAttachments } from './attachments.ts';
import { pointReads } from '../friction/point-reads.ts';
import { describeAllPast } from './watch/backfill.ts';
import { keepWatch } from './watch/keep.ts';
import { correctionReads } from './corrections.ts';
import { voiceStudies } from '../voice/study-run.ts';

/** How often a copy looks for conversations that wait on a host it has not heard from. */
const AWAY_MS = 15_000;
/** How often a copy tidies its people's conversation lists: often enough that one whose step is over is put away soon after its last turn ends. */
const TIDY_MS = 15_000;
/** How often a copy keeps what admins watch: a trial that is due to end, a problem that is over, a goal that was missed. */
const WATCH_MS = 60_000;
/** How often a copy looks for turns to resume now that their person's allowance reset. */
const RESUME_MS = 60_000;
/** How often a copy looks for conversations gone quiet: well inside the last twelfth of the shortest cache. */
const QUIET_MS = 10_000;

export interface SproutUpkeep {
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** A pass on a timer, each run a named piece of work in the load ledger. */
function every(ctx: AppContext, name: string, ms: number, run: () => Promise<void>): SproutUpkeep {
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    start: async () => {
      timer = setInterval(() => void ctx.load.loop(name, run).catch((err: unknown) => ctx.log.error('sprout.upkeep.failed', { pass: name, error: err })), ms);
    },
    stop: async () => clearInterval(timer),
  };
}

export function sproutUpkeep(ctx: AppContext): SproutUpkeep {
  const parts = [
    deskReads(ctx),
    explains(ctx),
    reviewChecks(ctx),
    titlePass(ctx),
    cardPass(ctx),
    saidWords(ctx),
    pointReads(ctx),
    correctionReads(ctx),
    voiceStudies(ctx),
    every(ctx, 'sprout away', AWAY_MS, async () => void (await tellAway(ctx))),
    every(ctx, 'sprout resume', RESUME_MS, async () => {
      for (const id of await resumeDue(ctx)) await advance(ctx, id);
    }),
    every(ctx, 'sprout quiet', QUIET_MS, async () => {
      const ids = await compactQuiet(ctx.db);
      for (const id of ids) await advance(ctx, id);
      if (ids.length) ctx.log.info('sprout.quiet', { compacted: ids.length });
    }),
    every(ctx, 'sprout watch', WATCH_MS, async () => {
      await describeAllPast(ctx);
      await keepWatch(ctx);
    }),
    every(ctx, 'sprout tidy', TIDY_MS, async () => {
      const done = await tidyConversations(ctx);
      await forgetAttachments(ctx.blob, done.removed);
      if (done.settled.length || done.removed.length || done.hidden.length) ctx.log.info('sprout.tidy', { settled: done.settled.length, removed: done.removed.length, hidden: done.hidden.length });
    }),
  ];
  return {
    start: async () => void (await Promise.all(parts.map((p) => p.start()))),
    stop: async () => void (await Promise.all(parts.map((p) => p.stop()))),
  };
}
