/**
 * Confidence (VAN-3161 point 3): how sure a goal's owner is of it, high,
 * medium, or low, and why. It falls before the number does, so it sits
 * beside the goal's progress. Only the goal's owner says it, by their own
 * hand: an agent, a job, an app, or an automation token is refused. It is
 * a `confidence` event, the only event that sets the goal's confidence.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, forbidden } from '../http.ts';
import { findItem, requireAuthor } from './access.ts';
import { ownHand } from './attest.ts';
import { membersOf, namedBy } from './gate.ts';
import { isGoal } from './goal.ts';
import { CONFIDENCES, type Confidence } from './goal-owner.ts';
import { NOTE_MAX, type ItemState } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

/** Why a caller may not say a goal's confidence, or undefined when they are its owner acting by their own hand. */
export function confidenceRefusal(p: Principal, item: Pick<ItemState, 'key' | 'owner'>): string | undefined {
  const hand = ownHand(p, item);
  if (hand === 'machine') return `only ${item.key}'s owner says how sure they are of it, by their own hand; an agent or a job never does. Put what you found in a note for them`;
  if (hand === 'unowned') return `${item.key} has no owner, and only a goal's owner says how sure they are; give it one first`;
  return hand === 'other' ? `only ${item.key}'s owner says how sure they are of it` : undefined;
}

/** The goal's owner says how sure they are of it. High needs no reason; medium and low say what is in the way. */
export async function setConfidence(ctx: AppContext, p: Principal, ref: string, input: { level: Confidence; note?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  if (!isGoal(f.kind.definition)) throw badRequest(`${f.item.key} is not a goal; only a goal takes a confidence`);
  const refused = confidenceRefusal(p, f.item);
  if (refused) throw forbidden(refused);
  if (!CONFIDENCES.includes(input.level)) throw badRequest(`confidence is ${CONFIDENCES.join(', ')}`);
  const note = input.note?.trim() ?? '';
  if (!note && input.level !== 'high') throw badRequest(`a ${input.level} confidence says what is in the way, in its note`);
  if (note.length > NOTE_MAX) throw badRequest(tooLong('note', note.length, `a confidence's note is at most ${NOTE_MAX} characters`));
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    return {
      events: [{ id: s.id, data: { type: 'confidence', level: input.level, ...(note ? { note } : {}) } }],
      line: `${s.key} confidence ${input.level}${note ? `: ${note.split('\n')[0]!.slice(0, 160)}` : ''}`,
      key: s.key,
      named: (x) => namedBy(f.kind.definition, x, members),
    };
  });
}
