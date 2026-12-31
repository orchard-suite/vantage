/**
 * A verdict that a stale item still holds (VAN-3111). What moved under its
 * approval is judged, and its footing moves forward to the versions judged,
 * so the queue offers it again. To say it no longer holds, move it back to
 * be shaped with a note. Anyone who writes the item's workspace gives the
 * verdict, a person or an agent: it approves nothing, and an item never
 * approved has nothing to hold. Named a waiting decision that holds the
 * item, the verdict says it stands however that decision is ruled.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { HttpError, badRequest } from '../http.ts';
import { findItem, requireAuthor } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import type { Judged, Pinned, PinnedStandard } from './footing.ts';
import { movedUnder, type Moved } from './footing-read.ts';
import { markOf, versionOf } from './footing-rules.ts';
import { movedOn } from './seen.ts';
import { NOTE_MAX } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';
import { holderOf, holds as heldNow, stand } from './held.ts';

export interface HoldsInput {
  readonly note?: string | undefined;
  /** Judge only what these ids name; every thing that moved when absent. */
  readonly only?: ReadonlySet<string> | undefined;
  /** Judge only the thing that moved by this name (`SHOP-2001`, `SW-3`, `shop/store box orders`, `standard/shop@4`), at `version`: a recheck run judges the version it read, and a later move is the next run's. */
  readonly change?: string | undefined;
  readonly version?: string | undefined;
  /** The mark of the changes the giver read (footing-rules.ts), as the item's card hands it out: refused when they are not all that moved. */
  readonly read?: string | undefined;
}

/** The versions a verdict judges: each moved thing at the version it has now. */
export function judgedOf(moved: readonly Moved[]): Judged {
  const items: Pinned[] = [];
  const records: Pinned[] = [];
  const boxes: Pinned[] = [];
  const shipped: string[] = [];
  let standard: PinnedStandard | undefined;
  for (const m of moved) {
    items.push(...(m.now.items ?? []));
    records.push(...(m.now.records ?? []));
    boxes.push(...(m.now.boxes ?? []));
    shipped.push(...(m.now.shipped ?? []));
    standard = m.now.standard ?? standard;
  }
  return { ...(items.length ? { items } : {}), ...(records.length ? { records } : {}), ...(boxes.length ? { boxes } : {}), ...(standard ? { standard } : {}), ...(shipped.length ? { shipped } : {}) };
}

const ids = (m: Moved): string[] => [...(m.now.items ?? []), ...(m.now.records ?? []), ...(m.now.boxes ?? [])].map((x) => x.id);

export async function holds(ctx: AppContext, p: Principal, ref: string, input: HoldsInput, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  const note = input.note?.trim();
  if (note && note.length > NOTE_MAX) throw badRequest(tooLong('note', note.length, `a note is at most ${NOTE_MAX} characters; attach a longer text as a file`));
  // A waiting decision that holds the item, named as the change: the item stands however it is ruled (VAN-0025).
  const holder = input.change ? await holderOf(ctx, p, input.change) : undefined;
  if (holder && (await heldNow(ctx.db, f.item.id, holder.target))) return stand(ctx, p, f, holder, note, key);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const open = new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.id));
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    if (!s.footing) throw new HttpError(409, `${s.key} was never approved, so nothing it rests on is pinned; it has nothing to hold`);
    const { moved, hidden } = await movedUnder({ ...ctx, db: tx }, s, open);
    if (input.read && moved.length && input.read !== (await markOf(tx, s.orgId, s.footing.standard, moved))) throw movedOn(`Something else changed since you opened this page, so your answer was not sent. Read what changed and answer again.`);
    const judged = moved.filter((m) => (!input.only || ids(m).some((id) => input.only!.has(id))) && (!input.change || m.name === input.change));
    if (!judged.length && input.change) throw new HttpError(409, `${s.key} has nothing named ${input.change} moved under it: it was judged already, or it rests on something else`);
    if (!judged.length) throw new HttpError(409, `${s.key} is not stale${hidden ? ' in anything you can open' : ''}: nothing it rests on moved since its approval`);
    if (input.version && judged.some((m) => versionOf(m) !== input.version)) throw new HttpError(409, `${input.change ?? 'what you judged'} moved again since the version you read; the run its new change fires judges ${s.key}`);
    const left = moved.length - judged.length + hidden;
    const line = `${s.key} still holds: judged ${judged.map((m) => m.name).join(', ')}${left ? `; ${left} more moved, so it stays stale until its owner judges ${left === 1 ? 'it' : 'them'}` : '; vantage_queue offers it again'}`;
    return { events: [{ id: s.id, data: { type: 'rechecked', judged: judgedOf(judged), ...(note ? { note } : {}) } }], line, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
}
