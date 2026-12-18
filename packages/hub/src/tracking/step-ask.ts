/**
 * Steps a person must do (VAN-3188). An ask is never an item: each step is
 * a question marked as a step on the work it blocks, with the step's words,
 * why only the person can do it, and one choice, that the person did it.
 * Every open step on the item meets the person as one card. The work reads as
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
import { refuseAsked } from './step-asked.ts';
import { GRANT_ACTS, STEP_NEEDS, STEPS_MAX, type GrantAct, type StepNeeds } from '@vantage/mcp';
import { maybe } from '../db/db.ts';
import { askedEvent, askedOf, plainQuestion, refuseRunQuestion, titled } from './questions.ts';
import { WRITTEN_TITLE_MAX, WRITTEN_TITLE_RULE } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

/** One step: what the person does, how, and why only they can. */
export interface StepLine {
  readonly title: string;
  readonly body?: string | undefined;
  readonly needs?: StepNeeds | undefined;
  readonly act?: GrantAct | undefined;
}

export interface StepInput {
  /** Every step the job needs from the person, at once (STEPS_MAX at most). */
  readonly steps?: readonly StepLine[] | undefined;
  /** One step, as an older agent door sends it: its title and how to do it, with no reason it is the person's. */
  readonly title?: string | undefined;
  readonly body?: string | undefined;
  /** Who does them: me, a person by email, or team:<slug>; else whoever a question on the item would ask. */
  readonly to?: string | undefined;
  /** Why a step comes after its person already did this run's earlier steps on the item. */
  readonly late?: string | undefined;
}

/** A step's words as its card shows them: the step in bold, then how to do it. */
export const stepText = (title: string, body?: string): string => (body ? `**${title}**\n\n${body}` : `**${title}**`);

/** The steps an input names, checked: each with words, why only the person can do it, and an act only beside needs act. */
export function stepsOf(input: StepInput): StepLine[] {
  if (input.steps && input.title !== undefined) throw badRequest('a task sends its steps as steps, every one at once; title goes inside each step');
  const lines: readonly StepLine[] = input.steps ?? (input.title !== undefined ? [{ title: input.title, body: input.body }] : []);
  if (!lines.length) throw badRequest('a task sends steps: every step the job needs from the person, at once, each with its title and needs');
  if (lines.length > STEPS_MAX) throw badRequest(`a task hands a person at most ${STEPS_MAX} steps at once; a job that needs more needs shaping first`);
  return lines.map((l) => {
    const title = l.title.trim();
    if (!title || title.length > WRITTEN_TITLE_MAX) throw badRequest(title ? tooLong('step', title.length, WRITTEN_TITLE_RULE) : 'a step has words: what the person does, as its title');
    if (input.steps && !l.needs) throw badRequest(`the step "${title}" says why only the person can do it: needs ${STEP_NEEDS.join(', ')}`);
    if (l.needs && !STEP_NEEDS.includes(l.needs)) throw badRequest(`needs is one of ${STEP_NEEDS.join(', ')}`);
    if (l.act && l.needs !== 'act') throw badRequest(`the step "${title}" names act ${l.act}, so its needs is act`);
    if (l.act && !GRANT_ACTS.includes(l.act)) throw badRequest(`act is one a person may grant their agents: ${GRANT_ACTS.join(', ')}`);
    return { title, ...(l.body?.trim() ? { body: l.body.trim() } : {}), ...(l.needs ? { needs: l.needs } : {}), ...(l.act ? { act: l.act } : {}) };
  });
}

/** Whether this run already asked steps on the item that its person has done: a new one is late, and says why. */
async function askedBefore(ctx: AppContext, itemId: string, run: string): Promise<boolean> {
  return !!(await maybe(
    ctx.db,
    `select 1 as x from item_events a where a.item_id = $1 and a.type = 'asked' and a.data ->> 'run' = $2 and (a.data ->> 'step')::boolean
       and exists (select 1 from item_events d where d.item_id = $1 and d.type = 'answered' and d.data ->> 'asked' = a.data ->> 'id') limit 1`,
    [itemId, run],
  ));
}

/**
 * Hands a person every step a job needs from them (VAN-3188), at once: one
 * card on the item, a button for each, and no item of its own. Any kind, in
 * any state but done. It moves nothing. A run that comes back with a step
 * after its person did its earlier ones says why it was not known at the start.
 */
export async function fileStep(ctx: AppContext, p: Principal, ref: string, input: StepInput, key: string | undefined): Promise<WriteAnswer> {
  requirePerson(p, 'handing a person a step');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const lines = stepsOf(input);
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  await refuseAsked(ctx, p.orgId, lines);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  requireWorker(f, members);
  if (f.item.class === 'done') throw new HttpError(409, `${f.item.key} is done; hand the steps out on the work that goes on, or reopen it first`);
  const late = input.late?.trim() || undefined;
  const isLate = !!p.run && (await askedBefore(ctx, f.item.id, p.run));
  if (isLate && !late) throw badRequest(`your run already asked its person for steps on ${f.item.key}, and they did them. A job brings every step it needs at the start, so say why this one could not be known then: late, in a line. It shows on the card`);
  const named = input.to ? [await ownerOf(ctx.db, p, input.to)] : undefined;
  const asked = await Promise.all(
    lines.map(async (l) => {
      const words = stepText(l.title, l.body);
      plainQuestion(words);
      refuseRunQuestion(words);
      return { line: l, ...(await titled(ctx, p, words, stepShape(f.item.key, { ...(l.needs ? { needs: l.needs } : {}), ...(l.act ? { act: l.act } : {}), ...(isLate && late ? { late } : {}) }))) };
    }),
  );
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const fresh = asked.filter((a) => !s.questions.some((q) => q.step && q.text === a.text));
    if (!fresh.length) return { events: [], line: `unchanged: ${s.key} already asks its person for ${asked.length === 1 ? 'the same step' : 'the same steps'}`, key: s.key, named: (x) => namedBy(def, x, members) };
    const to = named ?? askedOf(def, s, p.userId, 'yours');
    if (!to.length) throw badRequest(`${s.key} names nobody to do the steps; name them with to (an email, or team:<slug>)`);
    const titles = fresh.map((a) => a.line.title).join('; ');
    return { events: fresh.map((a) => ({ id: s.id, data: askedEvent(p, a.text, to, a.shape) })), line: `${s.key} asks its person to do ${fresh.length === 1 ? 'a step' : `${fresh.length} steps`}: ${titles}; they are one card on ${s.key}, a button for each, with no item of their own. It stays in ${s.state} and waits until they press "${STEP_DONE}" on each`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
}
