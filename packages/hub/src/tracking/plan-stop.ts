/**
 * Stop and Start again on a running sprint (VAN-3211). Only a person
 * does either. A Stop pauses every open item of the sprint that has its
 * go, so nothing in it starts again, and abort.ts stops each builder at
 * work on it at a safe point; its work so far is kept, and the sprint
 * stays running with nobody on it. Start again gives each of its open
 * items a fresh go, as the person, and the check starts what is free in
 * the sprint's order. Swap is a Stop of one sprint and a run of another,
 * in one batch.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, HttpError } from '../http.ts';
import type { Found } from './access.ts';
import { itemTransaction } from './feed.ts';
import { inPersonsConversation } from './filing.ts';
import { giveGo, keepGo } from './go-give.ts';
import { builderTakes, fromLabel } from './go.ts';
import { answerRetry } from './retry.ts';
import { actorOf } from './write.ts';

/** What an agent working by itself is told when it tries to stop or start a sprint again. */
export const A_PERSONS_SPRINT = "only a person stops a sprint or starts it again (VAN-3211): say what you would change in a note on the sprint";

interface Open {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly claimed: boolean;
  /** Its person started it past what it waits on: a start again keeps that. */
  readonly past: boolean;
  readonly root: string | null;
}

/** The open items of a running plan. */
async function openOf(ctx: AppContext, planId: string): Promise<Open[]> {
  return ctx.db.query<Open>(
    `select i.id, i.key, i.title, (i.claim_until is not null and i.claim_until > now() and i.claim_agent is not null) as claimed, coalesce((i.go ->> 'past')::boolean, false) as past, k.root
       from items i join item_kinds k on k.id = i.kind_id where i.plan_id = $1 and i.class not in ('done', 'parked') order by i.plan_rank collate "C", i.key`,
    [planId],
  );
}

/** Refuses a Stop or a Start again that no person asked for, or of a plan that does not run. */
async function refuse(ctx: AppContext, p: Principal, f: Found): Promise<void> {
  if (!(await inPersonsConversation(ctx.db, p.orgId, actorOf(p)))) throw new HttpError(403, A_PERSONS_SPRINT);
  if (f.item.class !== 'in-progress') throw badRequest(`${f.item.key} (${f.item.title}) is not running; only a running sprint stops or starts again. A draft starts with a move to running`);
}

/** Pauses every open item of a running plan, or gives each a fresh go, as the person. Answers the items and which of them a builder holds. */
export async function pausePlan(ctx: AppContext, p: Principal, f: Found, pause: boolean): Promise<{ open: number; claimed: string[]; ids: string[] }> {
  await refuse(ctx, p, f);
  const items = (await openOf(ctx, f.item.id)).filter((x) => builderTakes(x.root));
  const actor = actorOf(p);
  const from = fromLabel(p);
  await itemTransaction(ctx.db, async (tx) => {
    for (const x of items) {
      if (pause) await keepGo(tx, p.orgId, x.id, { paused: true }, actor);
      else if (!x.claimed) {
        await answerRetry(tx, p.orgId, x.id, actor);
        await giveGo(tx, p.orgId, x.id, { by: p.userId, ...(from ? { from } : {}), plan: f.item.id, ...(x.past ? { past: true as const } : {}) }, actor);
      }
    }
  });
  return { open: items.length, claimed: items.filter((x) => x.claimed).map((x) => x.key), ids: items.map((x) => x.id) };
}
