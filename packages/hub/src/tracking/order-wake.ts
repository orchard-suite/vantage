/**
 * Who an order's news wakes (VAN-5049 point 14): one chief of staff
 * conversation, and never a builder. In order:
 *
 * 1. The conversation that wrote the order: a Sprout conversation in the
 *    hub, or a session on its person's machine.
 * 2. For an order no conversation wrote (one started in a browser) that
 *    runs on its person's machine, the standing conversation they named
 *    for its program (ORC-1025).
 * 3. Else the person's conversation of the day in the hub, which always
 *    exists and needs no naming.
 *
 * A session that works an order itself (a walk-in, or the order the hub
 * wrote for that run's order) is a builder: the news is its own work,
 * so nothing is woken with it.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { sproutConfigured } from '../sprout/credential.ts';
import { dayOfPerson, today } from '../sprout/day.ts';
import { pickModel } from '../sprout/model-pick.ts';
import { conversationById, enqueue as sendToConversation } from '../sprout/store.ts';
import type { namedBy } from './gate.ts';
import { fromOf, MACHINE, seatOf, wakeWords, type OrderNews } from './order.ts';
import { standingFor } from './standing-run.ts';
import type { ItemState } from './state.ts';
import { append, HUB } from './store.ts';
import { isWalkIn } from './walk-in.ts';
import { folds, noteWake } from './wake-outcome.ts';
import { WAKE_HOLD_MINUTES, type Seat } from './wake-shape.ts';

/** The standing conversation that hears an order no conversation wrote; none for any other order, or where its person named none. */
const standingOf = async (db: Db, s: ItemState): Promise<Awaited<ReturnType<typeof standingFor>>> =>
  !fromOf(s.labels['from']) && seatOf(s) === MACHINE && s.owner?.kind === 'user' ? standingFor(db, s.orgId, s.owner.id, s.scope) : undefined;

/** The conversation in the hub that hears the order's news, by its id; none when a session on a machine hears it, or nobody does. */
async function hubConversation(ctx: AppContext, s: ItemState): Promise<string | undefined> {
  const from = fromOf(s.labels['from']);
  if (from && 'conversation' in from) {
    const row = await conversationById(ctx.db, from.conversation);
    if (!row) return undefined;
    // Once it rolled into history, the person's conversation of the day takes its place.
    const rolled = row.day !== null && row.day !== (await dayOfPerson(ctx, row.user_id, undefined));
    return rolled ? (await today(ctx, { orgId: row.org_id, userId: row.user_id }, row.model, undefined)).row.id : row.id;
  }
  if (from || isWalkIn(s.labels) || s.owner?.kind !== 'user' || (await standingOf(ctx.db, s))) return undefined;
  const owner = { orgId: s.orgId, userId: s.owner.id };
  return (await today(ctx, owner, (await pickModel(ctx, owner)).model, undefined)).row.id;
}

/** Wakes the order's chief of staff in the hub, where that is who hears it: the news goes to the conversation as a message from the hub. */
export async function wakeHub(ctx: AppContext, s: ItemState, news: OrderNews): Promise<void> {
  if (!sproutConfigured(ctx.config)) return;
  const to = await hubConversation(ctx, s);
  if (!to) return;
  await sendToConversation(ctx.db, to, wakeWords(s, news), { scheduled: true });
  ctx.log.info('order.woke', { order: s.key, conversation: to });
}

/**
 * Wakes the order's chief of staff on its person's machine, where that is
 * who hears it: the session that wrote the order, or the standing
 * conversation. A `woke` event names its run and seat, and that machine's
 * listener resumes it with the news the order was just told. Answers the
 * order's state after.
 */
export async function wakeSession(ctx: AppContext, tx: Db, s: ItemState, name: (x: ItemState) => ReturnType<typeof namedBy>): Promise<ItemState> {
  const from = fromOf(s.labels['from']);
  const standing = await standingOf(tx, s);
  const runId = from && 'run' in from ? from.run : standing?.run;
  if (!runId || isWalkIn(s.labels)) return s;
  const run = await maybe<{ agent_id: string | null; user_id: string | null; seat: Seat | null; own: boolean }>(tx, `select agent_id, user_id, seat, coalesce(handout ->> 'order' = $3, false) as own from runs where org_id = $1 and id = $2`, [s.orgId, runId, s.key]);
  if (!run?.agent_id || !run.user_id || run.own) return s;
  const until = new Date(Date.now() + WAKE_HOLD_MINUTES * 60_000).toISOString();
  const session = run.seat?.session ?? runId;
  if (await folds(tx, { orgId: s.orgId, itemId: s.id, run: runId })) {
    ctx.log.info('order.wake-folded', { order: s.key, run: runId });
    return s;
  }
  ctx.log.info('order.woke', { order: s.key, run: runId, standing: !!standing, machine: run.seat?.machine, app: run.seat?.app });
  const woke = await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'woke', run: runId, agentId: run.agent_id, userId: run.user_id, session, ...(run.seat ? { seat: run.seat } : {}), until }, actor: HUB, key: undefined, answer: standing ? `${s.key}: its news woke the conversation that stands for its program` : `${s.key}: its news woke the session that wrote it`, named: name });
  await noteWake(tx, { orgId: s.orgId, itemId: s.id, key: s.key, run: runId, userId: run.user_id, seat: run.seat ?? undefined, until });
  return woke;
}
