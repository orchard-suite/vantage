/**
 * What the order check does to an item or to the order, once it has
 * worked the order out (order-check.ts): it asks its person about an item
 * that stopped twice, takes one they let go off the order, nudges a run that went
 * quiet, finishes an order whose items all closed, and names the machine
 * an order's items start on.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { enqueue } from '../worker/jobs.ts';
import { hostsOf } from '../sprout/hosts.ts';
import { itemTransaction } from './feed.ts';
import { append, HUB, stateById } from './store.ts';
import { kindById, type KindDef } from './kinds.ts';
import { setList } from './order-lists.ts';
import { membersOf, namedBy } from './gate.ts';
import { hubAsksOf } from './questions.ts';
import { stoppedQuestion } from './hub-questions.ts';
import { stopsOf } from './stop-words.ts';
import { put } from './write.ts';
import { link } from './link-write.ts';
import { fromOf } from './order.ts';
import { NUDGE_MINUTES } from './order-items.ts';
import type { Seat } from './wake-shape.ts';
import type { ItemState } from './state.ts';

export { NUDGE_MINUTES };

/** An item of an order, as these acts name it. */
interface Stopped {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  /** The run that last claimed it. */
  readonly run: string | null;
}

const named = (g: Pick<Stopped, 'key' | 'title'>): string => `${g.key} (${g.title})`;

/** Asks the order's person, on the item that stopped, whether to try it again or let it go: the question holds that item alone. */
export async function askStopped(tx: Db, orgId: string, order: ItemState, g: Stopped, tries: number, host: boolean): Promise<void> {
  const goal = await stateById(tx, g.id, true);
  const kind = goal && (await kindById(tx, goal.kindId));
  if (!goal || !kind || !order.owner) return;
  const members = await membersOf(tx, orgId, kind.definition);
  await hubAsksOf(tx, orgId, goal, [order.owner], stoppedQuestion(named(order), named(g), tries, await stopsOf(tx, g.id, tries), host), (x) => namedBy(kind.definition, x, members));
}

/**
 * Takes an item its person let go off the order, as that person: their
 * answer is their word. An order of named items no longer waits on it,
 * and a plan's order loses it as it leaves the plan. The item itself
 * stays as it stands, for its person to place.
 */
export async function letGo(ctx: AppContext, owner: Principal, order: ItemState, g: Stopped, plan: boolean): Promise<void> {
  try {
    if (plan) await put(ctx, owner, { item: g.key, plan: null }, undefined);
    else await link(ctx, owner, order.key, { rel: 'waits-on', target: g.key, remove: true }, undefined);
  } catch (err) {
    ctx.log.warn('order.let-go.failed', { order: order.key, goal: g.key, error: err as Error });
    await itemTransaction(ctx.db, (tx) => setList(tx, order.orgId, order.id, 'paused', { add: [g.key] }, HUB));
  }
}

/**
 * Nudges the run of an item that went quiet: a note addressed to that run,
 * which it hears on its next beat, and one look back at the order once
 * `NUDGE_MINUTES` pass, queued by the event that said it went quiet.
 */
export async function nudge(tx: Db, orgId: string, order: ItemState, g: Stopped, position: string): Promise<void> {
  if (g.run) {
    const goal = await stateById(tx, g.id, true);
    const kind = goal && (await kindById(tx, goal.kindId));
    if (goal && kind) {
      const members = await membersOf(tx, orgId, kind.definition);
      await append(tx, { orgId, itemId: goal.id, before: goal, data: { type: 'noted', text: `The order ${order.key} (${order.title}) waits on this. Carry on, or say what stops you.`, to: g.run }, actor: HUB, key: undefined, answer: `${goal.key}: nudged its run`, named: (x) => namedBy(kind.definition, x, members) });
    }
  }
  await enqueue(tx, { orgId, kind: 'order-pass', payload: { order: order.id, goal: g.id }, runAt: new Date(Date.now() + NUDGE_MINUTES * 60_000), dedupeKey: `order-nudge:${g.id}:${position}` });
}

/** Moves an order whose items all closed to its done state. */
export async function finish(tx: Db, orgId: string, s: ItemState, def: KindDef, name: (x: ItemState) => ReturnType<typeof namedBy>): Promise<void> {
  const to = def.moves.find((m) => m.from === s.state && def.states.find((x) => x.id === m.to)?.class === 'done')?.to;
  if (!to) return;
  await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to, class: 'done', note: 'Every item it waits on closed.' }, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${to}: every goal closed`, named: name });
}

/** The machine the hub starts an order's items on: the one its person wrote it on when they named that a host, else the first they named; none when they named none. */
export async function machineOf(ctx: AppContext, s: Pick<ItemState, 'orgId' | 'labels'>, p: Pick<Principal, 'orgId' | 'userId'>): Promise<string | undefined> {
  const hosts = await hostsOf(ctx.db, { orgId: p.orgId, userId: p.userId });
  if (!hosts.length) return undefined;
  const from = fromOf(s.labels['from']);
  const run = from && 'run' in from ? await maybe<{ seat: Seat | null }>(ctx.db, 'select seat from runs where org_id = $1 and id = $2', [s.orgId, from.run]) : undefined;
  return (hosts.find((h) => h.machine === run?.seat?.machine) ?? hosts[0])!.machine;
}
