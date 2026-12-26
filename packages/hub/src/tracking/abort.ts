/**
 * Abort (VAN-3064): while an agent's run holds an item, the one way anyone
 * else changes it is to stop the run. The person the claim is for, or an
 * author of the item, aborts it with why. Abort ends the claim, puts a stop
 * for the run on the broker (the released event's broker copy carries the
 * run), and stays in the item's history with who aborted and why.
 * A person's abort is also a pause (VAN-3211): every open order that
 * carries the item holds it until they start it again, written before
 * the abort so the order never starts it again in between. A start whose
 * builder is still on its way ends there: its conversation is stopped and
 * settled, so nothing takes the item up later.
 * An abort of a running sprint is its Stop (plan-stop.ts): every open item
 * of it pauses, and each run on one is aborted with the same why.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { findItem, requireAuthor, type Found } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { claimHolds, holderLabel } from './liveness.ts';
import { NOTE_MAX } from './state.ts';
import { pauseInOrders } from './start.ts';
import { endStarts } from '../sprout/start-ends.ts';
import { isPlan } from './plans.ts';
import { pausePlan } from './plan-stop.ts';
import { actorOf, commit, repeat, type WriteAnswer } from './write.ts';

export async function abort(ctx: AppContext, p: Principal, ref: string, why: string, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const note = why.trim();
  if (!note) throw badRequest('an abort says why: send the reason as its text');
  if (note.length > NOTE_MAX) throw badRequest(`why is at most ${NOTE_MAX} characters`);
  const f = await findItem(ctx, p, ref);
  if (isPlan(f.kind.definition)) return stopPlan(ctx, p, f, note, key);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const named = (x: Parameters<typeof namedBy>[1]) => namedBy(f.kind.definition, x, members);
  const open = f.item.class !== 'done' && f.item.class !== 'parked';
  const paused = open && ['person', 'token'].includes(actorOf(p).kind) && (f.item.claim?.userId === p.userId || f.caller.role === 'author') ? await pauseInOrders(ctx, p, f.item) : 0;
  // A builder on its way never comes: its start ends before it takes the item.
  const ended = open && f.caller.role === 'author' ? await endStarts(ctx, p.orgId, [f.item.id]) : 0;
  const held = paused ? ` It is paused in its order, and starts again when you start it.` : '';
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const c = s.claim;
    if (!c?.agentId || !(await claimHolds(tx, p.orgId, c))) return { events: [], line: ended ? `${s.key}: its builder was on its way, and does not come.${held}` : paused ? `${s.key}: no agent's run held it.${held}` : `unchanged: no agent's run holds ${s.key}; abort stops one that does`, key: s.key, named };
    if (c.userId !== p.userId) requireAuthor(f);
    return { events: [{ id: s.id, data: { type: 'released', userId: c.userId, how: 'stopped', run: c.run, note } }], line: `${s.key}: the run of ${await holderLabel(tx, c)} is aborted, and the item is free.${held}`, key: s.key, named };
  });
}

/** A running sprint's Stop: it pauses all its open work, and aborts each builder's run on it. */
async function stopPlan(ctx: AppContext, p: Principal, f: Found, note: string, key: string | undefined): Promise<WriteAnswer> {
  requireAuthor(f);
  const { open, claimed, ids } = await pausePlan(ctx, p, f, true);
  // A builder on its way to one of its items never comes.
  await endStarts(ctx, p.orgId, ids);
  let stopped = 0;
  for (const k of claimed) {
    const a = await abort(ctx, p, k, note, key ? `${key}:${k}` : undefined).catch((err: unknown) => (ctx.log.info('plan.stop.abort', { item: k, error: err as Error }), undefined));
    if (a?.status === 'done') stopped++;
  }
  const builders = stopped ? `${stopped === 1 ? 'One builder stopped' : `${stopped} builders stopped`}, its work so far kept. ` : '';
  return { status: 'done', line: `${f.item.key} (${f.item.title}) is stopped. ${builders}Its ${open} open ${open === 1 ? 'item is' : 'items are'} paused, and start again when you start the sprint again.`, key: f.item.key };
}
