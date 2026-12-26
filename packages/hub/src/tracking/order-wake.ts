/**
 * Who an order's news wakes (VAN-5049 point 14): one chief of staff
 * conversation, and never a builder. In order:
 *
 * 1. The conversation that wrote the order: a Sprout conversation, or a
 *    session on its person's machine.
 * 2. For an order no conversation wrote (one started in a browser) that
 *    runs on its person's machine, the standing conversation they named
 *    for its program (ORC-1025).
 * 3. Else the person's Sprout conversation of the day, which always exists
 *    and needs no naming, where a conversation of theirs that names no
 *    place runs.
 *
 * A session that works an order itself (a walk-in, or the order the hub
 * wrote for that run's order) is a builder: the news is its own work,
 * so nothing is woken with it.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { dayOfPerson, today } from '../sprout/day.ts';
import { advance } from '../sprout/hosted.ts';
import { pickModel } from '../sprout/model-pick.ts';
import { placeOfPerson } from '../sprout/start.ts';
import { conversationById, enqueue as sendToConversation } from '../sprout/store.ts';
import type { namedBy } from './gate.ts';
import { fromOf, MACHINE, seatOf, wakeWords, type OrderNews } from './order.ts';
import { standingFor } from './standing-run.ts';
import type { ItemState } from './state.ts';
import { append, HUB } from './store.ts';
import { isWalkIn } from './walk-in.ts';
import { folds, noteWake } from './wake-outcome.ts';
import type { ProgramFacts } from '../program/facts.ts';
import { WAKE_HOLD_MINUTES, type Seat } from './wake-shape.ts';

/** The standing conversation that hears an order no conversation wrote; none for any other order, or where its person named none. */
const standingOf = async (db: Db, s: ItemState): Promise<Awaited<ReturnType<typeof standingFor>>> =>
  !fromOf(s.labels['from']) && seatOf(s) === MACHINE && s.owner?.kind === 'user' ? standingFor(db, s.orgId, s.owner.id, s.scope) : undefined;

/** The person's conversation of the day, found or made where a conversation of theirs that names no place runs; none where Sprout runs nowhere for them. */
async function dayConversationOf(ctx: AppContext, owner: { readonly orgId: string; readonly userId: string }, model?: string): Promise<string | undefined> {
  const found = await placeOfPerson(ctx, owner);
  if (!found) return undefined;
  const template = found.place.template?.name;
  return (await today(ctx, owner, model ?? (await pickModel(ctx, found.p, { template })).model, undefined, { host: found.place.host, ...(template ? { template } : {}) })).row.id;
}

/** The Sprout conversation that hears the order's news, by its id; none when a session on a machine hears it, or nobody does. */
async function sproutConversation(ctx: AppContext, s: ItemState): Promise<string | undefined> {
  const from = fromOf(s.labels['from']);
  if (from && 'conversation' in from) {
    const row = await conversationById(ctx.db, from.conversation);
    if (!row) return undefined;
    // Once it rolled into history, the person's conversation of the day takes its place.
    const rolled = row.day !== null && row.day !== (await dayOfPerson(ctx, row.user_id, undefined));
    return rolled ? dayConversationOf(ctx, { orgId: row.org_id, userId: row.user_id }, row.model) : row.id;
  }
  if (from || isWalkIn(s.labels) || s.owner?.kind !== 'user' || (await standingOf(ctx.db, s))) return undefined;
  return dayConversationOf(ctx, { orgId: s.orgId, userId: s.owner.id });
}

/** Wakes the order's chief of staff in Sprout, where that is who hears it: the news goes to the conversation as a message from the hub, and its host hears it now. */
export async function wakeHub(ctx: AppContext, s: ItemState, news: OrderNews): Promise<void> {
  const to = await sproutConversation(ctx, s);
  if (!to) return;
  await sendToConversation(ctx.db, to, wakeWords(s, news), { scheduled: true });
  await advance(ctx, to);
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

/** What a program holds once an order closes: its next item, and each open item no initiative reaches; or that it holds nothing. */
export function aheadLines(a: Pick<ProgramFacts, 'goal' | 'stray'>): string[] {
  const out: string[] = [];
  if (a.goal) out.push(`${a.goal.key} (${a.goal.title}) is the roadmap's next item.`);
  if (a.stray.total) {
    const more = a.stray.total - a.stray.rows.length;
    out.push(`${a.stray.total === 1 ? 'One open item sits' : `${a.stray.total} open items sit`} off the roadmap, where no epic reaches: ${a.stray.rows.map((r) => `${r.key} (${r.title})`).join(', ')}${more > 0 ? `, and ${more} more` : ''}. Sort each under an epic, close it, or name it as your person's to do.`);
  }
  if (!out.length) out.push('The roadmap holds no open item, and no open work sits off it.');
  return out;
}
