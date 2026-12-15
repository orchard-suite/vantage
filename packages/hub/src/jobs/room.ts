/**
 * What an install may still spend (VAN-3119): what holds a fire back for
 * money, and what the runtime holds a job's conversation to (ORC-0077
 * point 1).
 */
import type { AppContext } from '../context.ts';
import { budgetText, windowStart } from './budget.ts';
import { jobSettings, type Install } from './install.ts';
import { jobRuns, metersOf, spentSince } from './meter.ts';

/** What an install may still spend, in US dollars: the least its budget in its window (VAN-3119) and the organization's cap this month leave; Infinity with neither. `held` is why a fire holds back for money: one of them is spent, or the meter cannot say. */
export async function installRoom(ctx: AppContext, i: Install, now = new Date()): Promise<{ readonly usd: number; readonly held?: string }> {
  const settings = await jobSettings(ctx.db, i.orgId);
  if (i.budget === null && settings.cap === null) return { usd: Infinity };
  const runs = await jobRuns(ctx, i.orgId, now);
  if (!runs) return { usd: 0, held: 'a budget is set, but this hub reads no catalog to meter it' };
  if (runs.error) return { usd: 0, held: `the meter could not be read: ${runs.error}` };
  const own = i.budget === null ? Infinity : i.budget.amount - spentSince(runs.rows, i.id, windowStart(i.budget, now));
  if (own <= 0) return { usd: 0, held: `the job is at its budget of ${budgetText(i.budget!)}` };
  // The cap counts every job's runs this month, an install removed since among them: the money was spent.
  const total = [...metersOf(runs.rows, now).values()].reduce((s, m) => s + m.month, 0);
  const cap = settings.cap === null ? Infinity : settings.cap - total;
  if (cap <= 0) return { usd: 0, held: 'the organization is at its cap for jobs this month' };
  return { usd: Math.min(own, cap) };
}
