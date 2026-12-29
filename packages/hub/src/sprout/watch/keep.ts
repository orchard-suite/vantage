/** What the worker keeps of the watch over Sprout, once a minute: a problem that is over is closed. */
import type { AppContext } from '../../context.ts';
import { closeProblems } from './problems.ts';
import { foldTurns } from './fold.ts';

export async function keepWatch(ctx: AppContext): Promise<void> {
  await foldTurns(ctx);
  await closeProblems(ctx);
}
