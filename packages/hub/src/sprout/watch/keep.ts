/** What the worker keeps of the watch over Sprout, once a minute: the day's counts, what is wrong now, the versions on trial, and the organization's own checks. */
import type { AppContext } from '../../context.ts';
import { keepChecks } from './checks.ts';
import { foldTurns } from './fold.ts';
import { keepIncidents } from './incidents.ts';
import { dropOldSlots } from '../room/keep.ts';
import { closeProblems, dropOldFails } from './problems.ts';
import { keepTrials } from './trials-act.ts';

export async function keepWatch(ctx: AppContext): Promise<void> {
  await foldTurns(ctx);
  await closeProblems(ctx);
  await keepIncidents(ctx);
  await keepTrials(ctx);
  await keepChecks(ctx);
  await dropOldFails(ctx.db);
  await dropOldSlots(ctx.db);
}
