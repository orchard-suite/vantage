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
import { startReach } from '../starters.ts';
import { asksWho } from './start-asks.ts';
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
  /** Its start stands: it has a go nobody paused, and no yes holds it. */
  readonly stands: boolean;
  readonly space: string;
}

/** The open items of a running plan. */
async function openOf(ctx: AppContext, planId: string): Promise<Open[]> {
  return ctx.db.query<Open>(
    `select i.id, i.key, i.title, (i.claim_until is not null and i.claim_until > now() and i.claim_agent is not null) as claimed, coalesce((i.go ->> 'past')::boolean, false) as past, k.root, i.workspace_id as space,
            (i.go is not null and not coalesce((i.go ->> 'paused')::boolean, false) and i.go ->> 'held' is distinct from 'right') as stands
       from items i join item_kinds k on k.id = i.kind_id where i.plan_id = $1 and i.class not in ('done', 'parked') order by i.plan_rank collate "C", i.key`,
    [planId],
  );
}

/** Refuses a Stop or a Start again that no person asked for, or of a plan that does not run. */
async function refuse(ctx: AppContext, p: Principal, f: Found): Promise<void> {
  if (!(await inPersonsConversation(ctx.db, p.orgId, actorOf(p)))) throw new HttpError(403, A_PERSONS_SPRINT);
  if (f.item.class !== 'in-progress') throw badRequest(`${f.item.key} (${f.item.title}) is not running; only a running sprint stops or starts again. A draft starts with a move to running`);
}

/** What a Stop or a Start again did: the items it reached, those a builder holds, and for a Start again, how many ask for a yes and whom, and how many are not the person's to start. */
export interface PlanPress {
  readonly open: number;
  readonly claimed: readonly string[];
  readonly ids: readonly string[];
  readonly asks: number;
  readonly who: string;
  readonly not: number;
}

/**
 * Pauses every open item of a running plan, or gives each a fresh go, as
 * the person. Anyone who edits the plan stops it; a Start again starts
 * what the person may start, asks for a yes for the rest they may ask for
 * (VAN-2045), and leaves a start that already stands to whoever gave it.
 */
export async function pausePlan(ctx: AppContext, p: Principal, f: Found, pause: boolean): Promise<PlanPress> {
  await refuse(ctx, p, f);
  const items = (await openOf(ctx, f.item.id)).filter((x) => builderTakes(x.root));
  const actor = actorOf(p);
  const from = fromLabel(p);
  const reach = pause ? new Map() : await startReach(ctx.db, p.userId, items.map((x) => x.id));
  const asks = pause ? [] : items.filter((x) => !x.claimed && !x.stands && reach.get(x.id) === 'asks');
  const who = [...new Set(await Promise.all([...new Set(asks.map((x) => x.space))].map((s) => asksWho(ctx, s))))].join(', and ');
  await itemTransaction(ctx.db, async (tx) => {
    for (const x of items) {
      if (pause) await keepGo(tx, p.orgId, x.id, { paused: true }, actor);
      else if (!x.claimed && (reach.get(x.id) === 'starts' || asks.includes(x))) {
        await answerRetry(tx, p.orgId, x.id, actor);
        await giveGo(tx, p.orgId, x.id, { by: p.userId, ...(from ? { from } : {}), plan: f.item.id, ...(x.past ? { past: true as const } : {}) }, actor);
      }
    }
  });
  return { open: items.length, claimed: items.filter((x) => x.claimed).map((x) => x.key), ids: items.map((x) => x.id), asks: asks.length, who, not: pause ? 0 : items.filter((x) => !x.claimed && !x.stands && !reach.has(x.id)).length };
}
