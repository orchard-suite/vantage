/**
 * The Orrery actions a kind's moves start (VAN-3064, VAN-6002). The binding
 * lives in Orrery: an action names the hub events that start it in its `on`,
 * and a move's event is `vantage.item.moved` with the item's kind, from, and
 * to in its data. The flow editor reads which actions each move starts, and
 * attaches one by asking Orrery to add one `on` entry to the action, never a
 * copy in the kind. The action is handed the item's key and the move's event
 * id, and Orrery starts it once for each event, so a retry acts once.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { catalogCall } from '../catalog/ask.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { personOf } from '../standards/steward.ts';
import { orreryActions } from '../widgets/orrery-actions.ts';
import { MOVED, moveKey, type MoveAction, type MoveActions } from './move-actions-shape.ts';

const OnSchema = z.object({ event: z.string(), where: z.record(z.string(), z.string()).optional(), as: z.string() }).loose();
const AttachedSchema = z.object({ action: z.object({ id: z.string(), title: z.string() }).loose(), added: z.boolean() }).loose();
const ListedSchema = z.object({ actions: z.array(z.object({ id: z.string(), title: z.string(), on: z.array(OnSchema).default([]), defined: z.enum(['git', 'desk']).optional() }).loose()) }).loose();

/** Whether an `on` entry starts on this kind's move: its event, its kind, its to, and its from when it names one. */
const onMove = (kind: string, from: string, to: string) => (o: z.output<typeof OnSchema>): boolean => o.event === MOVED && o.where?.['kind'] === kind && o.where['to'] === to && (o.where['from'] === undefined || o.where['from'] === from);

/** The actions each of a kind's moves starts, and those the reader may attach; none where the hub reads no catalog. */
export async function moveActions(ctx: AppContext, p: Principal, kind: string, moves: readonly { readonly from: string; readonly to: string }[]): Promise<MoveActions | undefined> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return undefined;
  try {
    const listed = ListedSchema.parse(await catalogCall(ctx, p.orgId, setting, 'GET', `/v1/actions?on=${encodeURIComponent(MOVED)}`));
    const byMove: Record<string, MoveAction[]> = {};
    for (const m of moves) {
      const starts = listed.actions.filter((a) => a.on.some(onMove(kind, m.from, m.to)));
      if (starts.length) byMove[moveKey(m.from, m.to)] = starts.map((a) => ({ id: a.id, title: a.title, ...(setting.web ? { href: `${setting.web}/actions/${encodeURIComponent(a.id)}` } : {}) }));
    }
    return { byMove, offered: await orreryActions(ctx, p) };
  } catch (err) {
    const error = (err as Error).name === 'TimeoutError' ? 'Orrery did not answer in time' : (err as Error).message;
    ctx.log.warn('flow.actions.unread', { kind, error });
    return { byMove: {}, offered: [], error };
  }
}

/** Makes an action start on a kind's move: one `on` entry Orrery adds to the action, run for the person who attached it, and nothing else of it changed. */
export async function attachMoveAction(ctx: AppContext, p: Principal, kind: string, move: { readonly from: string; readonly to: string }, actionId: string): Promise<string> {
  const setting = catalogAsk(ctx.config);
  if (!setting) throw new HttpError(409, 'this hub reads no Orrery catalog, so a move starts no action');
  const entry = { event: MOVED, where: { kind, from: move.from, to: move.to }, as: await personOf(ctx.db, p) };
  const got = AttachedSchema.parse(await catalogCall(ctx, p.orgId, setting, 'POST', `/v1/actions/${encodeURIComponent(actionId)}/on`, entry));
  ctx.log.info('flow.action.attached', { kind, from: move.from, to: move.to, action: got.action.id, added: got.added, by: p.userId });
  return got.added ? `${got.action.title} now starts when an item of ${kind} moves from ${move.from} to ${move.to}` : `${got.action.title} already starts on ${move.from} to ${move.to}`;
}
