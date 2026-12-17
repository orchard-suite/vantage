/**
 * The reader's review on the Goals place's Mine cut (VAN-3108, VAN-3161):
 * how their goals' review weights add up, when each checkpoint comes
 * round with its pack, and their reports, whose goals they read. Read from
 * their personal workspace's goals view, so the place and that view agree.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { goalsView } from '../tracking/goals-view.ts';
import { goalsModel } from './goal-view.ts';

export interface GoalsReview {
  /** The review weights of the reader's goals, added up; they aim at 100. */
  readonly weight: number;
  /** The checkpoints of the review year and when each comes round, as a sentence. */
  readonly reviews: string;
  readonly warn?: string;
  readonly packs: readonly { readonly name: string; readonly href: string }[];
  readonly reports: readonly { readonly name: string; readonly href: string }[];
}

/** The reader's review for a year, or nothing when they keep no personal workspace or no review. */
export async function reviewOf(ctx: AppContext, p: Principal, year: number): Promise<GoalsReview | undefined> {
  const own = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.kind === 'personal' && w.owner_user_id === p.userId);
  if (!own) return undefined;
  const b = goalsModel(await goalsView(ctx, p, own.slug, year), own.name).body;
  if (b.kind !== 'person') return undefined;
  return { weight: b.weight, reviews: b.reviews, ...(b.warn ? { warn: b.warn } : {}), packs: b.packs, reports: b.reports };
}
