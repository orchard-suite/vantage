/**
 * A new space's plans (VAN-3211): it starts with two plans with no dates,
 * Now and Next, both drafts, owned by the person who made the space. Work
 * in neither is the backlog. Nothing starts until a person runs a plan.
 * A space that already holds work or a plan list keeps what it has, so a
 * space made before this starts with none.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { personPrincipal } from '../models/desk.ts';
import { put } from './write.ts';

/** The plans a new space starts with, in their order. */
export const STARTING_PLANS = [
  { title: 'Now', goal: 'What we work on now' },
  { title: 'Next', goal: 'What we work on after Now' },
] as const;

/** Gives a new space its Now and Next plans; answers the keys it made, none for a space that holds work or plans already. */
export async function startingPlans(ctx: AppContext, workspaceId: string): Promise<string[]> {
  const ws = await maybe<{ slug: string; owner_user_id: string | null }>(ctx.db, "select slug, owner_user_id from workspaces where id = $1 and kind in ('personal', 'team') and disabled_at is null", [workspaceId]);
  if (!ws?.owner_user_id) return [];
  if (await maybe(ctx.db, 'select 1 as x from items where workspace_id = $1 limit 1', [workspaceId])) return [];
  if (await maybe(ctx.db, "select 1 as x from item_kinds where workspace_id = $1 and root = 'plan'", [workspaceId])) return [];
  const p = await personPrincipal(ctx.db, ws.owner_user_id);
  if (!p) return [];
  const made: string[] = [];
  for (const x of STARTING_PLANS) {
    const a = await put(ctx, p, { kind: `${ws.slug}/plans`, title: x.title, labels: { goal: x.goal }, owner: 'me' }, `space-plans:${workspaceId}:${x.title}`);
    made.push(a.key);
  }
  ctx.log.info('space.plans', { workspaceId, plans: made });
  return made;
}
