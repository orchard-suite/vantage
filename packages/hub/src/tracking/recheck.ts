/**
 * A verdict that a stale item still holds (VAN-3111). What moved under its
 * approval is judged, and its footing moves forward to the versions judged,
 * so the queue offers it again. To say it no longer holds, move it back to
 * be shaped with a note. Anyone who writes the item's workspace gives the
 * verdict, a person or an agent: it approves nothing, and an item never
 * approved has nothing to hold.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { HttpError, badRequest } from '../http.ts';
import { findItem, requireAuthor } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import type { Judged, Pinned, PinnedStandard } from './footing.ts';
import { movedUnder, type Moved } from './footing-read.ts';
import { NOTE_MAX } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

export interface HoldsInput {
  readonly note?: string | undefined;
  /** Judge only what these ids name; every thing that moved when absent. */
  readonly only?: ReadonlySet<string> | undefined;
}

/** The versions a verdict judges: each moved thing at the version it has now. */
export function judgedOf(moved: readonly Moved[]): Judged {
  const items: Pinned[] = [];
  const records: Pinned[] = [];
  const boxes: Pinned[] = [];
  let standard: PinnedStandard | undefined;
  for (const m of moved) {
    items.push(...(m.now.items ?? []));
    records.push(...(m.now.records ?? []));
    boxes.push(...(m.now.boxes ?? []));
    standard = m.now.standard ?? standard;
  }
  return { ...(items.length ? { items } : {}), ...(records.length ? { records } : {}), ...(boxes.length ? { boxes } : {}), ...(standard ? { standard } : {}) };
}

const ids = (m: Moved): string[] => [...(m.now.items ?? []), ...(m.now.records ?? []), ...(m.now.boxes ?? [])].map((x) => x.id);

export async function holds(ctx: AppContext, p: Principal, ref: string, input: HoldsInput, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  const note = input.note?.trim();
  if (note && note.length > NOTE_MAX) throw badRequest(`a note is at most ${NOTE_MAX} characters; attach a longer text as a file`);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const open = new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.id));
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    if (!s.footing) throw new HttpError(409, `${s.key} was never approved, so nothing it rests on is pinned; it has nothing to hold`);
    const { moved, hidden } = await movedUnder({ ...ctx, db: tx }, s, open);
    const judged = moved.filter((m) => !input.only || ids(m).some((id) => input.only!.has(id)));
    if (!judged.length) throw new HttpError(409, `${s.key} is not stale${hidden ? ' in anything you can open' : ''}: nothing it rests on moved since its approval`);
    const left = moved.length - judged.length + hidden;
    const line = `${s.key} still holds: judged ${judged.map((m) => m.name).join(', ')}${left ? `; ${left} more moved, so it stays stale until its owner judges ${left === 1 ? 'it' : 'them'}` : '; vantage_queue offers it again'}`;
    return { events: [{ id: s.id, data: { type: 'rechecked', judged: judgedOf(judged), ...(note ? { note } : {}) } }], line, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
}
