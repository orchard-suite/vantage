/**
 * A step a person must do (VAN-3188). An ask is never an item: the step is
 * a card on the work it blocks, a question marked as a step, with the
 * step's words and one choice, that the person did it. The work reads as
 * waiting on them until they press it, or say in words why they cannot;
 * either clears the card, and what waits on it goes on as on any answer.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { findItem, requireNotManaged, requireWorker } from './access.ts';
import { requirePerson } from './apps.ts';
import { membersOf, namedBy } from './gate.ts';
import { ownerOf } from './owner.ts';
import { STEP_DONE, stepShape } from './question-shape.ts';
import { askedEvent, askedOf, plainQuestion, refuseRunQuestion, titled } from './questions.ts';
import { WRITTEN_TITLE_MAX, WRITTEN_TITLE_RULE } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

export interface StepInput {
  /** The step, in a few words: what the person does. */
  readonly title: string;
  /** How to do it, when the title is not enough. */
  readonly body?: string | undefined;
  /** Who does it: me, a person by email, or team:<slug>; else whoever a question on the item would ask. */
  readonly to?: string | undefined;
}

/** A step's words as its card shows them: the step in bold, then how to do it. */
export const stepText = (title: string, body?: string): string => (body ? `**${title}**\n\n${body}` : `**${title}**`);

/**
 * Hands a person a step on the item (VAN-3188): a card on the item, and no
 * item of its own. Any kind, in any state but done. It moves nothing.
 */
export async function fileStep(ctx: AppContext, p: Principal, ref: string, input: StepInput, key: string | undefined): Promise<WriteAnswer> {
  requirePerson(p, 'handing a person a step');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const title = input.title.trim();
  if (!title || title.length > WRITTEN_TITLE_MAX) throw badRequest(title ? tooLong('step', title.length, WRITTEN_TITLE_RULE) : 'a step has words: what the person does, as its title');
  const words = stepText(title, input.body?.trim() || undefined);
  plainQuestion(words);
  refuseRunQuestion(words);
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  requireWorker(f, members);
  if (f.item.class === 'done') throw new HttpError(409, `${f.item.key} is done; hand the step out on the work that goes on, or reopen it first`);
  const named = input.to ? [await ownerOf(ctx.db, p, input.to)] : undefined;
  const { text, shape } = await titled(ctx, p, words, stepShape(f.item.key));
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    if (s.questions.some((q) => q.step && q.text === text)) return { events: [], line: `unchanged: ${s.key} already asks its person for the same step`, key: s.key, named: (x) => namedBy(def, x, members) };
    const to = named ?? askedOf(def, s, p.userId, 'yours');
    if (!to.length) throw badRequest(`${s.key} names nobody to do the step; name them with to (an email, or team:<slug>)`);
    return { events: [{ id: s.id, data: askedEvent(p, text, to, shape) }], line: `${s.key} asks its person to do a step: ${title}; it is a card on ${s.key}, with no item of its own. It stays in ${s.state} and waits until they press "${STEP_DONE}"`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
}
