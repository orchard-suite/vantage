/**
 * A builder's turn is its hold on the item. The conversation a Start opened
 * on an item (works `start`) holds it while a turn of it runs, or while
 * work that turn left running goes on. When the turn ends with neither, the
 * builder rests: the hub lets go of the item for it, as `rested`, with why
 * when its host said why. A builder its machine cut off by starting again
 * is let go of as `restarted`: its go starts it again, and never counts
 * that start against the item. So the item never says a builder works it when
 * none does, and whatever moves the item next moves at once:
 *
 * - its Done when is met: the item closed, and nothing is left to let go;
 * - it asked its person, or it waits on a thing the hub sees: the same
 *   conversation is woken once that ends (wake-hosted.ts);
 * - anything else is a stop: the check of started work starts it again in the same
 *   conversation, told why and what is left, and after `TRIES` starts with
 *   nothing gained it asks the person (go-check.ts).
 *
 * The next turn takes the item back (`claimStarted`).
 *
 * A session a person opened stays open once its turn ends, so its beats
 * keep its claims alive. An item it waits on is let go of as its turn ends
 * (`setTurn`), or its own claim would hold back the wake it waits for.
 */
import { inHand } from '../sprout/chat-step.ts';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { hubSession, type Principal } from '../auth/principal.ts';
import { SPROUT_AGENT } from '../sprout/agent.ts';
import { hostedRun } from '../sprout/hosted-run.ts';
import { itemTransaction } from './feed.ts';
import { appendOn, claimHolds, tellPerson } from './liveness.ts';
import type { Appended } from './notify-items.ts';
import type { EventData, ReleaseHow } from './state.ts';
import { HUB, stateById } from './store.ts';
import { turnRan } from './wake-outcome.ts';
import { wakePass } from './wake.ts';
import { tellReworked } from './worked.ts';

/** Whose turn a session is on: the agent's while it works, its person's once its turn ended and it waits for them. */
export type Turn = 'agent' | 'person';

/**
 * Keeps whose turn one of the person's own runs is on (VANW-1354), as the
 * plugin's hooks say it: a prompt or a tool call makes it the agent's, a
 * turn that ends with nothing left for the agent makes it the person's. A
 * run the person does not hold, or that never beat, is left as it is.
 */
export async function setTurn(ctx: AppContext, p: Principal, run: string, turn: Turn): Promise<{ readonly turn: Turn | null }> {
  const row = await maybe<{ turn: Turn }>(ctx.db, 'update runs set turn = $4, turn_at = now() where org_id = $1 and id = $2 and user_id = $3 returning turn', [p.orgId, run, p.userId, turn]);
  if (!row) return { turn: null };
  if (turn === 'agent') await turnRan(ctx.db, p.orgId, p.userId, run);
  else await letGoWaiting(ctx, p.orgId, run);
  await tellPerson(ctx.db, p.userId);
  return { turn: row.turn };
}

/** A turn that ended with background work of its own still running: whose turn it is stays the agent's, and it lets go of what it waits on all the same, for that work may outlast the wait. */
export async function pauseTurn(ctx: AppContext, p: Principal, run: string): Promise<{ readonly turn: Turn | null }> {
  const row = await maybe<{ turn: Turn | null }>(ctx.db, 'select turn from runs where org_id = $1 and id = $2 and user_id = $3', [p.orgId, run, p.userId]);
  if (row) await letGoWaiting(ctx, p.orgId, run);
  return { turn: row?.turn ?? null };
}

/** A run whose turn ended lets go of each item it is the waiter of, then the wake pass runs: a wait that ended while the turn still ran wakes it now. */
async function letGoWaiting(ctx: AppContext, orgId: string, run: string): Promise<void> {
  const rows = await ctx.db.query<{ id: string }>("select id from items where org_id = $1 and claim_run = $2 and claim_until > now() and waiter ->> 'run' = $2 and class not in ('done', 'parked') order by key", [orgId, run]);
  if (!rows.length) return;
  const told: Appended[] = [];
  for (const { id } of rows) {
    await itemTransaction(ctx.db, async (tx) => {
      const s = await stateById(tx, id, true);
      if (s?.claim?.run === run && s.waiter?.run === run) await appendOn(tx, orgId, id, HUB, () => [{ type: 'released', userId: s.claim!.userId, how: 'rested' }], (x) => `${x.key} is let go of: the turn that worked it ended, and it waits`, told);
    });
  }
  await tellReworked(ctx, told);
  await wakePass(ctx, orgId);
  ctx.log.info('run.waits', { run, items: rows.length });
}

/** The longest reason a rest keeps: one line of what the host said. */
const WHY_MAX = 300;
const oneLine = (text: string): string => {
  const line = text.trim().split('\n')[0]!.trim();
  return line.length > WHY_MAX ? `${line.slice(0, WHY_MAX - 1).trimEnd()}…` : line;
};

/** The builder in this conversation rests: its item is let go of, unless a turn goes on there or another run took the item. Nothing for a conversation no Start opened. */
export async function rest(ctx: AppContext, conversationId: string, why?: string, how: Extract<ReleaseHow, 'rested' | 'restarted'> = 'rested'): Promise<void> {
  const c = await maybe<{ org_id: string; item_id: string; user_id: string; state: string; run: string | null }>(
    ctx.db,
    `select c.org_id, c.item_id, c.user_id, c.state, (select r.id from runs r where r.org_id = c.org_id and r.user_id = c.user_id and coalesce(r.seat ->> 'thread', r.seat ->> 'session') = h.session order by r.started_at desc limit 1) as run
       from sprout_conversations c join sprout_hosted h on h.conversation_id = c.id
      where c.id = $1 and c.works = 'start' and c.item_id is not null and ${inHand()} and h.turn is null and h.held is null and c.state in ('done', 'failed')
        and not exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken'))`,
    [conversationId],
  );
  if (!c) return;
  // The run its session is, the one it is on the shared host, and the one Sprout claims under for a conversation of its own (VAN-2009).
  const runs = [...(c.run ? [c.run] : []), hostedRun(conversationId), hubSession(SPROUT_AGENT.id, conversationId)];
  const told: Appended[] = [];
  const release: EventData = { type: 'released', userId: c.user_id, how, ...(why ? { note: oneLine(why) } : {}) };
  const rested = await itemTransaction(ctx.db, async (tx) => {
    const s = await stateById(tx, c.item_id, true);
    if (!s || s.class === 'done' || s.class === 'parked') return false;
    const mine = s.claim !== null && runs.includes(s.claim.run);
    if (!mine) {
      if (s.holders.length || (s.claim && (await claimHolds(tx, c.org_id, s.claim)))) return false;
      // What became of its start: nothing took the item up, or a run let go of it. A start that failed before anything took it up says so itself (starting.ts), and a rest is said once.
      const last = await maybe<{ type: string; how: string | null }>(
        tx,
        `select e.type, e.data ->> 'how' as how from item_events e
          where e.item_id = $1 and e.type in ('claimed', 'released', 'run-ended')
            and e.at > coalesce((select max(t.at) from item_events t where t.item_id = $1 and t.type = 'told' and t.data -> 'started' ? $1), (select created_at from sprout_conversations where id = $2))
          order by e.position desc limit 1`,
        [c.item_id, conversationId],
      );
      if (last?.how === 'rested' || last?.how === 'restarted' || (!last && c.state === 'failed')) return false;
    }
    return !!(await appendOn(tx, c.org_id, s.id, HUB, () => [release], (x) => `${x.key} is let go of: its builder's turn ended`, told));
  });
  // What else its run took up, such as a part, is let go of with it.
  const others = await ctx.db.query<{ id: string }>('select id from items where org_id = $1 and claim_run = any($2::text[]) and claim_until > now() order by key', [c.org_id, runs]);
  for (const o of others) {
    await itemTransaction(ctx.db, async (tx) => {
      const s = await stateById(tx, o.id, true);
      if (s?.claim && runs.includes(s.claim.run)) await appendOn(tx, c.org_id, s.id, HUB, () => [release], (x) => `${x.key} is let go of: its builder's turn ended`, told);
    });
  }
  // What it waited on may have ended while its turn still ran: it is woken here, before the check of started work reads a stop.
  if (rested) await wakePass(ctx, c.org_id);
  await tellReworked(ctx, told);
  if (rested || others.length) await tellPerson(ctx.db, c.user_id);
  ctx.log.info('item.rested', { conversationId, rested });
}
