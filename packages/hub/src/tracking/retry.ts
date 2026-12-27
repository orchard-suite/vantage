/**
 * The hub's question on an item that stopped with nothing gained (VAN-5041
 * point 11), and a person's Start as its answer: the press is their word
 * to try it again.
 */
import type { Db } from '../db/db.ts';
import { stateById, append, type Actor } from './store.ts';
import { kindById } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { TRY_AGAIN } from './hub-questions.ts';
import type { ItemState, Question } from './state.ts';

/** The hub's open question of an item that stopped with nothing gained: try it again, or let it go. */
export const retryAsked = (s: Pick<ItemState, 'questions'>): Question | undefined => s.questions.find((q) => q.by === null && q.choices?.some((c) => c.label === TRY_AGAIN));

/** Answers that question on an item, as who pressed Start; nothing when it asks none. */
export async function answerRetry(tx: Db, orgId: string, itemId: string, actor: Actor): Promise<void> {
  const s = await stateById(tx, itemId, true);
  const q = s && retryAsked(s);
  const kind = q && (await kindById(tx, s.kindId));
  if (!q || !kind) return;
  const members = await membersOf(tx, orgId, kind.definition);
  await append(tx, { orgId, itemId, before: s, data: { type: 'answered', asked: q.id, answer: TRY_AGAIN }, actor, key: undefined, answer: `${s.key} answered: ${TRY_AGAIN}`, named: (x) => namedBy(kind.definition, x, members) });
}
