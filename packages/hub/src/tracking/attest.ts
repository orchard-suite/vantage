/**
 * An attestation (VAN-3105): what a goal's owner vouches for on top of what
 * the record shows, in points of the way to its target, with a note naming
 * the work it covers. Only the goal's owner attests, by their own hand: an
 * agent, a job, an app, or an automation token is refused, and measures
 * with evidence instead. It is an `attested` event, the only event that
 * sets the goal's `attested` points.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, forbidden } from '../http.ts';
import { findItem, requireAuthor } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { isGoal } from './goal.ts';
import { attestedAfter } from './goal-owner.ts';
import { NOTE_MAX, type ItemState } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

/** Why a caller is not a goal's owner acting by their own hand: a machine, a goal with no owner, or another person; undefined when they are. */
export function ownHand(p: Principal, item: Pick<ItemState, 'owner'>): 'machine' | 'unowned' | 'other' | undefined {
  if (p.agent || p.background || p.module || p.connector || p.mirror || p.importing || p.token?.kind === 'automation') return 'machine';
  if (!item.owner) return 'unowned';
  const mine = item.owner.kind === 'user' ? item.owner.id === p.userId : p.teamIds.includes(item.owner.id);
  return mine ? undefined : 'other';
}

/** Why a caller may not attest a goal, or undefined when they are its owner acting by their own hand. */
export function attestRefusal(p: Principal, item: Pick<ItemState, 'key' | 'owner'>): string | undefined {
  const measure = `an agent or a job measures it with evidence in the note instead: vantage_item {"actions":[{"item":"${item.key}","measure":42,"note":"the work and where it shows"}]}`;
  const hand = ownHand(p, item);
  if (hand === 'machine') return `only ${item.key}'s owner attests, by their own hand; ${measure}`;
  if (hand === 'unowned') return `${item.key} has no owner, and only a goal's owner attests; give it one first`;
  return hand === 'other' ? `only ${item.key}'s owner attests; ${measure}` : undefined;
}

/** The goal's owner adds points on top of what the record shows, naming the work they cover. */
export async function attest(ctx: AppContext, p: Principal, ref: string, input: { points: number; note: string }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  if (!isGoal(f.kind.definition)) throw badRequest(`${f.item.key} is not a goal; only a goal takes an attestation`);
  const refused = attestRefusal(p, f.item);
  if (refused) throw forbidden(refused);
  if (!Number.isFinite(input.points) || input.points === 0 || Math.abs(input.points) > 100) throw badRequest('an attestation is points of the way to the target, from -100 to 100 and not 0; a negative takes some back');
  const note = input.note.trim();
  if (!note) throw badRequest("an attestation names the work it covers in its note, so the goals job never counts that work again");
  if (note.length > NOTE_MAX) throw badRequest(tooLong('note', note.length, `an attestation's note is at most ${NOTE_MAX} characters`));
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const after = attestedAfter(s.labels['attested'], input.points);
    return {
      events: [{ id: s.id, data: { type: 'attested', points: input.points, note } }],
      line: `${s.key} attested ${input.points > 0 ? '+' : ''}${input.points} points for: ${note.split('\n')[0]!.slice(0, 160)}; ${after} points attested in all`,
      key: s.key,
      named: (x) => namedBy(f.kind.definition, x, members),
    };
  });
}
