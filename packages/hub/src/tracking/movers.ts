/**
 * The fold of who moves next (ORC-4026), over many open items at once:
 * what the catalog row carries, what the check that carries orders mends,
 * and the faults counted by space. Each item's mover is its next turn's,
 * read the way its card reads it, so the three never disagree.
 */
import type { AppContext } from '../context.ts';
import { claimOf } from './item-turn.ts';
import { criteriaOf } from './criteria.ts';
import { allAtOnce } from './turn-reads.ts';
import { kindById, type KindRow } from './kinds.ts';
import { FAULTS, type Fault, type Mover } from './mover.ts';
import { statesByIds } from './store.ts';
import { handedOn, turnOf, type Turn } from './turn.ts';
import type { ItemState } from './state.ts';

/** How many items one read of states holds. */
const BATCH = 200;

/** One open item and who moves it next. */
export interface ItemMover {
  readonly item: ItemState;
  readonly kind: KindRow;
  readonly mover: Mover;
  /** Its next turn, read the way its card reads it. */
  readonly turn: Turn;
  /** Its turn is carried on by design by other than the run that worked it (VANW-1410). */
  readonly handed: boolean;
}

/** Who moves each open item next: every open item of the organization, or only those named; with `kept` false, a started item's turn leaves out the move its check keeps. */
export async function moversOf(ctx: AppContext, orgId: string, only?: readonly string[], kept = true): Promise<ItemMover[]> {
  if (only && !only.length) return [];
  const ids = (await ctx.dbRead.query<{ id: string }>(`select id from items where org_id = $1 and class not in ('done', 'parked')${only ? ' and id = any($2::text[])' : ''} order by key`, only ? [orgId, only] : [orgId])).map((r) => r.id);
  const kinds = new Map<string, KindRow | undefined>();
  const out: ItemMover[] = [];
  for (let i = 0; i < ids.length; i += BATCH) {
    const states = await statesByIds(ctx.dbRead, ids.slice(i, i + BATCH));
    const reads = await allAtOnce(ctx, states);
    for (const read of states) {
      // Without the kept move, a started item's turn is read from the item alone: what the check that keeps the move works it out from.
      const item = kept ? read : { ...read, go: null };
      if (!kinds.has(item.kindId)) kinds.set(item.kindId, await kindById(ctx.dbRead, item.kindId));
      const kind = kinds.get(item.kindId);
      if (!kind) continue;
      const def = kind.definition;
      // The turn's words are not read here, so its people stand as their roles; who they are is on the item.
      const claim = item.claim ? await claimOf(ctx, item) : {};
      const criteria = !def.owner ? criteriaOf(await reads.body(item), item.ticks) : [];
      const turn = await turnOf(ctx, { item, def, owner: item.owner ? 'its owner' : null, asker: null, holders: item.holders, claim: claim.claim, criteria }, reads);
      if (turn) out.push({ item, kind, mover: turn.mover, turn, handed: handedOn(turn) });
    }
  }
  return out;
}

/** Open things whose mover is nobody, by space and by fault: what the catalog and the log count (ORC-4026 point 2). */
export function faultsBySpace(movers: readonly ItemMover[]): Map<string, Record<Fault, number>> {
  const out = new Map<string, Record<Fault, number>>();
  for (const { item, mover } of movers) {
    if (mover.kind !== 'nobody') continue;
    const n = out.get(item.workspaceId) ?? (Object.fromEntries(FAULTS.map((f) => [f, 0])) as Record<Fault, number>);
    n[mover.fault]++;
    out.set(item.workspaceId, n);
  }
  return out;
}
