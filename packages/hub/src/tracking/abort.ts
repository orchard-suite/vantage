/**
 * Abort (VAN-3064): while an agent's run holds an item, the one way anyone
 * else changes it is to stop the run. The person the claim is for, or an
 * author of the item, aborts it with why. Abort ends the claim, puts a stop
 * for the run on the broker (the released event's broker copy carries the
 * run), and stays in the item's history with who aborted and why.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { findItem, requireAuthor } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { claimHolds, holderLabel } from './liveness.ts';
import { NOTE_MAX } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

export async function abort(ctx: AppContext, p: Principal, ref: string, why: string, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const note = why.trim();
  if (!note) throw badRequest('an abort says why: send the reason as its text');
  if (note.length > NOTE_MAX) throw badRequest(`why is at most ${NOTE_MAX} characters`);
  const f = await findItem(ctx, p, ref);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const named = (x: Parameters<typeof namedBy>[1]) => namedBy(f.kind.definition, x, members);
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const c = s.claim;
    if (!c?.agentId || !(await claimHolds(tx, p.orgId, c))) return { events: [], line: `unchanged: no agent's run holds ${s.key}; abort stops one that does`, key: s.key, named };
    if (c.userId !== p.userId) requireAuthor(f);
    return { events: [{ id: s.id, data: { type: 'released', userId: c.userId, how: 'stopped', run: c.run, note } }], line: `${s.key}: the run of ${await holderLabel(tx, c)} is aborted, and the item is free`, key: s.key, named };
  });
}
