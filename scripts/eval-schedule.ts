/**
 * The eval run's schedule (VAN-5061). The evals judge main once a day,
 * whoever landed and however, and again when a fix lands while a case holds:
 * the runner's machine asks `eval-run.ts --main` each hour, from its checkout
 * of Vantage, and that starts a run only when one is due. The run itself
 * exports main and judges it with main's own code.
 *
 *   bun scripts/eval-schedule.ts            install or refresh the schedule on this machine
 *   bun scripts/eval-schedule.ts --now      install it, and start a run now
 *   bun scripts/eval-schedule.ts --remove   take it off this machine
 *
 * It runs on macOS, through launchd. An hour the machine sleeps through
 * runs when it wakes, and the next run covers all that landed since.
 */
import { HOME } from './eval-run.ts';
import { schedule, type Job } from './schedule.ts';

export const EVAL_JOB: Job = { label: 'org.orchard-suite.vantage.eval-run', run: ['eval-run.ts', '--main'], when: { every: 3600 }, home: HOME };

if (import.meta.main) schedule(EVAL_JOB, process.argv.slice(2), 'each hour it asks for a run of main, and one starts when due: once a day, and when a fix lands while a case holds');
