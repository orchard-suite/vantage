/**
 * Steps a person must do (VAN-3188). An ask is never an item: each step is
 * a question marked as a step on the work it blocks, with the step's words,
 * why only the person can do it, and how the hub can tell it is done: a
 * check the hub looks at by itself (step-checks.ts), or why no machine can
 * see it. Every open step on the item meets the person as one card. The
 * work reads as waiting on them until the hub finds each step done, they
 * press the one choice of a step no machine can see, or they say in words
 * why they cannot; each clears the step, and what waits on it goes on as
 * on any answer.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { findItem, requireNotManaged, requireWorker } from './access.ts';
import { requirePerson } from './apps.ts';
import { membersOf, namedBy } from './gate.ts';
import { ownerOf } from './owner.ts';
import { STEP_DONE, stepShape, type QuestionShape } from './question-shape.ts';
import type { EventData, Question } from './state.ts';
import { askingSide } from './still-asked.ts';
import { lookAtSteps, refuseCheck, type StepsLooked } from './step-checks.ts';
import { refuseAsked } from './step-asked.ts';
import { NO_DROP } from './step-secret.ts';
import { CHECK_IT_YOURSELF, GRANT_ACTS, NOT_A_STEP, PRESENCE_NEEDS, STEP_LINE_MAX, STEP_NEEDS, STEPS_MAX, StepCheckSchema, StepWatchSchema, asksToCheck, seenByHub, type GrantAct, type StepCheck, type StepNeeds } from '@vantage/mcp';
import { criteriaOf } from './criteria.ts';
import { bodyOf } from './item-turn.ts';
import { refuseSeen } from './step-blind.ts';
import { actionSteps } from './step-paths.ts';
import { maybe } from '../db/db.ts';
import { askedEvent, askedOf, plainQuestion, refuseRunQuestion, titled } from './questions.ts';
import { refuseSentNowhere } from './sent-nowhere.ts';
import { WRITTEN_TITLE_MAX, WRITTEN_TITLE_RULE } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

/** One step as a caller sends it: what the person does, how, and why only they can. */
export interface StepLine {
  readonly title: string;
  readonly body?: string | undefined;
  readonly needs?: StepNeeds | undefined;
  readonly act?: GrantAct | undefined;
  /** How the hub tells it is done by itself. */
  readonly check?: StepCheck | undefined;
  /** Why no machine can see whether it is done, in place of a check. */
  readonly unseen?: string | undefined;
  /** With unseen, required: what the side that asked runs itself after the press, and what that must show. */
  readonly verify?: string | undefined;
  /** With unseen: what the person will change, so a report that one changed shows on the row and wakes the run that waits. */
  readonly watch?: readonly string[] | undefined;
  /** With needs body, sign-in, or human: why no tool can do the act. */
  readonly because?: string | undefined;
  /** The number of the item's open Done when line the step blocks. */
  readonly blocks?: number | undefined;
  /** The step's words as its asker sent them, where the hub said them again at the door. */
  readonly sent?: string | undefined;
}

/** One step the hub took: it always says which presence it needs, and the line it blocks. */
export interface CheckedStep extends StepLine {
  readonly needs: StepNeeds;
  readonly blocks: number;
}

export interface StepInput {
  /** Every step the job needs from the person, at once (STEPS_MAX at most). */
  readonly steps?: readonly StepLine[] | undefined;
  /** Who does them: me, a person by email, or team:<slug>; else whoever a question on the item would ask. */
  readonly to?: string | undefined;
  /** Why a step comes after its person already did this run's earlier steps on the item. */
  readonly late?: string | undefined;
}

/** A step's words as its card shows them: the step in bold, then how to do it. */
export const stepText = (title: string, body?: string): string => (body ? `**${title}**\n\n${body}` : `**${title}**`);

/** The steps an input names, checked: each with words, why only the person can do it, and an act only beside needs act. */
export function stepsOf(input: StepInput): CheckedStep[] {
  const lines: readonly StepLine[] = input.steps ?? [];
  if (!lines.length) throw badRequest('a task sends steps: every step the job needs from the person, at once, each with its title and needs');
  if (lines.length > STEPS_MAX) throw badRequest(`a task hands a person at most ${STEPS_MAX} steps at once; a job that needs more needs shaping first`);
  return lines.map((l) => {
    const title = l.title.trim();
    if (!title || title.length > WRITTEN_TITLE_MAX) throw badRequest(title ? tooLong('step', title.length, WRITTEN_TITLE_RULE) : 'a step has words: what the person does, as its title');
    if (asksToCheck(title)) throw badRequest(`the step "${title}" asks a person to check work. ${CHECK_IT_YOURSELF}`);
    if (!l.needs) throw badRequest(`the step "${title}" says which presence only the person can give: needs ${STEP_NEEDS.join(', ')}. ${NOT_A_STEP}`);
    if (!STEP_NEEDS.includes(l.needs)) throw badRequest(`needs is one of ${STEP_NEEDS.join(', ')}, on the step "${title}". ${NOT_A_STEP}`);
    const because = l.because?.trim() || undefined;
    if (PRESENCE_NEEDS.includes(l.needs) && !because) throw badRequest(`the step "${title}" needs ${l.needs}, so it says why no tool can do the act: because, in one line the person reads. ${NOT_A_STEP}`);
    if (PRESENCE_NEEDS.includes(l.needs) && !l.body?.trim()) throw badRequest(`the step "${title}" needs ${l.needs}, so it says where to do the act and how, in steps the person follows: body. The title is only the card's heading, and a person opens the card cold (VAN-3147)`);
    if (because && !PRESENCE_NEEDS.includes(l.needs)) throw badRequest(`because goes with needs ${PRESENCE_NEEDS.join(', ')}; the hub sees a secret or an act end on the card`);
    if (because && (because.length > STEP_LINE_MAX || because.includes('\n'))) throw badRequest(`because is one line of at most ${STEP_LINE_MAX} characters, on the step "${title}"`);
    if (l.blocks === undefined) throw badRequest(`the step "${title}" names the Done when line it blocks, by its number: blocks. A step that blocks none is never asked: leave it out, and say in your closing report it can be started later (VAN-3188 point 6)`);
    if (l.act && l.needs !== 'act') throw badRequest(`the step "${title}" names act ${l.act}, so its needs is act`);
    if (l.act && !GRANT_ACTS.includes(l.act)) throw badRequest(`act is one a person may grant their agents: ${GRANT_ACTS.join(', ')}`);
    return { title, ...(l.body?.trim() ? { body: l.body.trim() } : {}), needs: l.needs, ...(l.act ? { act: l.act } : {}), ...(because ? { because } : {}), ...(l.sent ? { sent: l.sent } : {}), blocks: l.blocks, ...provenBy(title, l) };
  });
}

/** How to say a step's proof, as a refusal names it. */
const PROOF_RULE = `A person is never asked whether they did what a machine can see (VAN-3188). Send check: one place to look and what done reads as there, {"hub": "an address on this hub", "has" or "lacks": "words", "found": "what a pass means"}, or {"connector": "an http connector", "path": "/x", "read": "$.path", "pass": ["text"], "found": "..."}, or {"catalog": "kind/key", "read": "$.fields.health", "pass": ["text"], "found": "..."} for a thing the estate's catalog keeps, or will keep once the step is done. Only when no machine can see it, send unseen: why, in a line they read, and the hub looks in the catalog for what the step names before it believes it; verify: what you run yourself once they press, and what it must show, since their press is never the proof; and watch: what they will change, so a report of the change shows on the row and wakes your run (guide#a-step-proves-itself)`;

/** A step's check or its reason for none, checked: one of them, unless the hub sees the step end by itself. */
function provenBy(title: string, l: StepLine): Pick<CheckedStep, 'check' | 'unseen' | 'verify' | 'watch'> {
  const unseen = l.unseen?.trim() || undefined;
  if (seenByHub(l)) {
    if (l.check || unseen || l.verify || l.watch) throw badRequest(`the step "${title}" ends on its card, where the hub sees it: a secret is typed there and an act is granted there. Send no check, unseen, or verify with it`);
    return {};
  }
  if (l.check && unseen) throw badRequest(`the step "${title}" sends check or unseen, never both. ${PROOF_RULE}`);
  if (!l.check && !unseen) throw badRequest(`the step "${title}" says how the hub can tell it is done. ${PROOF_RULE}`);
  const verify = l.verify?.trim() || undefined;
  if (l.check && verify) throw badRequest(`the step "${title}" sends verify beside unseen; a check is what proves a step that has one`);
  if (unseen) {
    if (!verify) throw badRequest(`the step "${title}" says what you run yourself once its person has done it, and what that must show: verify, in one line. Their press only tells you to look: it proves nothing and meets no line. With nothing to run after it, the step asks them to check your work. ${CHECK_IT_YOURSELF}`);
    if (verify.length > STEP_LINE_MAX || verify.includes('\n')) throw badRequest(`verify is one line of at most ${STEP_LINE_MAX} characters, on the step "${title}"`);
    if (unseen.length > STEP_LINE_MAX || unseen.includes('\n')) throw badRequest(`unseen is one line of at most ${STEP_LINE_MAX} characters, on the step "${title}"`);
    const watch = l.watch === undefined ? undefined : StepWatchSchema.safeParse(l.watch);
    if (watch && !watch.success) throw badRequest(`watch on the step "${title}" is at most 5 addresses of 3 to 500 characters, each as its own system names the thing`);
    return { unseen, verify, ...(watch ? { watch: watch.data } : {}) };
  }
  if (l.watch) throw badRequest(`the step "${title}" sends watch beside unseen; a check names what it watches in its own watch`);
  const parsed = StepCheckSchema.safeParse(l.check);
  if (!parsed.success) throw badRequest(`the check on the step "${title}" is refused (${parsed.error.issues.map((i) => i.message).join('; ')}). ${PROOF_RULE}`);
  return { check: parsed.data };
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
  if (!ctx.drop && lines.some((l) => l.needs === 'secret')) throw new HttpError(409, NO_DROP);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  requireWorker(f, members);
  if (f.item.class === 'done') throw new HttpError(409, `${f.item.key} is done; hand the steps out on the work that goes on, or reopen it first`);
  const blocked = await refuseUnblocking(ctx, f.item, lines);
  await refuseActionSteps(ctx, p, lines);
  // The same step with the same claim, sent again, was looked for when it came.
  const claimed = new Set((f.item.questions ?? []).flatMap((q) => [q.text, q.sent ?? q.text].map((t) => `${t}\n${q.unseen ?? ''}`)));
  await refuseSeen(ctx, p, lines.flatMap((l) => (l.unseen && !claimed.has(`${stepText(l.title, l.body)}\n${l.unseen}`) ? [{ title: l.title, unseen: l.unseen, watch: l.watch, line: blocked.get(l.blocks) ?? '' }] : [])));
  const late = input.late?.trim() || undefined;
  // Words already on the card are not judged again: sent again, they only give the open step its proof, and bring nothing late.
  const onCard = new Set((f.item.questions ?? []).flatMap((q) => (q.step ? [q.text, q.sent ?? q.text] : [])));
  const brings = lines.some((l) => !onCard.has(stepText(l.title, l.body)));
  const isLate = brings && !!p.run && (await askedBefore(ctx, f.item.id, p.run));
  if (isLate && !late) throw badRequest(`your run already asked its person for steps on ${f.item.key}, and they did them. A job brings every step it needs at the start, so say why this one could not be known then: late, in a line. It shows on the card`);
  for (const l of lines) if (l.check) await refuseCheck(ctx, p, f.item, l.title, l.check);
  const named = input.to ? [await ownerOf(ctx.db, p, input.to)] : undefined;
  const asked = await Promise.all(
    lines.map(async (l) => {
      const words = stepText(l.title, l.body);
      if (!onCard.has(words)) {
        plainQuestion(words);
        refuseSentNowhere(words);
        refuseRunQuestion(words);
      }
      return { line: l, words, ...(await titled(ctx, p, words, stepShape({ needs: l.needs, blocks: l.blocks, ...(l.because ? { because: l.because } : {}), ...(l.sent ? { sent: l.sent } : {}), ...(l.act ? { act: l.act } : {}), ...(isLate && late ? { late } : {}), ...(l.check ? { check: l.check } : {}), ...(l.unseen ? { unseen: l.unseen } : {}), ...(l.verify ? { verify: l.verify } : {}), ...(l.watch ? { watch: l.watch } : {}) }))) };
    }),
  );
  const written = await commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    // An open step is the same step by the words it was sent in, by those words as the hub links them now, or by the words its card shows where the hub said them again.
    const open = (a: (typeof asked)[number]): Question | undefined => s.questions.find((q) => q.step && (q.text === a.text || q.text === a.words || q.sent === a.words));
    const fresh = asked.filter((a) => !open(a));
    // The same step sent again by the side that asked gives the open step its proof: a check, or why none can see it.
    const proved = asked.flatMap((a) => {
      const q = open(a);
      return q && askingSide(q, s, p) && !sameProof(q, a.shape) ? [{ q, a }] : [];
    });
    if (!fresh.length && !proved.length) return { events: [], line: `unchanged: ${s.key} already asks its person for ${asked.length === 1 ? 'the same step' : 'the same steps'}`, key: s.key, named: (x) => namedBy(def, x, members) };
    const to = fresh.length ? (named ?? askedOf(def, s, p.userId, 'yours')) : [];
    if (fresh.length && !to.length) throw badRequest(`${s.key} names nobody to do the steps; name them with to (an email, or team:<slug>)`);
    const events: EventData[] = [...proved.map(({ q, a }): EventData => ({ type: 'reworded', asked: q.id, text: q.text, ...a.shape, ...(q.sent ? { sent: q.sent, ...(q.because ? { because: q.because } : {}) } : {}), ...(q.late ? { late: q.late } : {}) })), ...fresh.map((a) => askedEvent(p, a.text, to, a.shape))];
    const said = [
      ...(fresh.length ? [`asks its person to do ${fresh.length === 1 ? 'a step' : `${fresh.length} steps`}: ${fresh.map((a) => a.line.title).join('; ')}; they are one card on ${s.key}, a row for each, with no item of their own`] : []),
      ...(proved.length ? [`${proved.length === 1 ? 'its open step' : `${proved.length} of its open steps`} now ${proved.length === 1 ? 'says' : 'say'} how the hub can tell: ${proved.map(({ a }) => a.line.title).join('; ')}`] : []),
    ];
    return { events: events.map((data) => ({ id: s.id, data })), line: `${s.key} ${said.join('; and ')}. It stays in ${s.state}. The hub looks at each step that has a check by itself and ends it when it passes; a step no machine can see waits until its person presses "${STEP_DONE}", and then you run what its verify says: the press meets no line. Withdraw takes one back by its title`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
  if (written.status !== 'done') return written;
  // The first look comes with the card: a step already done never reaches its person.
  const looked = await lookAtSteps(ctx, await findItem(ctx, p, ref), { when: 'made', who: p.userId }).catch((err: unknown): StepsLooked => {
    ctx.log.warn('step.look.failed', { item: f.item.key, error: err instanceof Error ? err.message : String(err) });
    return { found: [], queued: 0 };
  });
  return looked.found.length ? { ...written, line: `${written.line}. The hub looked at once and found ${looked.found.length === 1 ? 'one' : looked.found.length} already done, so it never asks: ${looked.found.join(' ')}` } : written;
}

/**
 * A step blocks an open Done when line of its item, named by its number
 * (VAN-3188 point 6). Work the item does not need in order to be done is
 * never a step: a step that names no line, or one already met, is refused.
 * Answers the lines by their numbers.
 */
async function refuseUnblocking(ctx: AppContext, item: Parameters<typeof bodyOf>[1] & { readonly key: string; readonly ticks: Parameters<typeof criteriaOf>[1] }, lines: readonly CheckedStep[]): Promise<ReadonlyMap<number, string>> {
  const list = criteriaOf(await bodyOf(ctx, item), item.ticks);
  const open = list.filter((c) => !c.tick);
  const named = open.length ? ` Its open lines: ${open.map((c) => `${c.n}. ${c.text}`).join('; ')}` : '';
  for (const l of lines) {
    const c = list.find((x) => x.n === l.blocks);
    if (!list.length) throw badRequest(`${item.key} has no Done when line, so the step "${l.title}" blocks none of its checks. Write the line it blocks into the item's Done when first, or leave the step out and say in your closing report it can be started later (VAN-3188 point 6)`);
    if (!c) throw badRequest(`${item.key} has no Done when line ${l.blocks}, on the step "${l.title}".${named}`);
    if (c.tick) throw badRequest(`${item.key}'s Done when line ${l.blocks} is met already, so the step "${l.title}" blocks nothing: leave it out.${named}`);
  }
  return new Map(list.map((c) => [c.n, c.text]));
}

/** A step whose act an action in the catalog does is an approval (ORC-2007): the refusal names the action to ask for in its place. */
async function refuseActionSteps(ctx: AppContext, p: Principal, lines: readonly CheckedStep[]): Promise<void> {
  const found = await actionSteps(ctx, p, lines.filter((l) => l.needs !== 'secret' && l.needs !== 'act'));
  if (!found.length) return;
  throw badRequest(`${found.map((x) => `the step "${x.title}" is an act Orrery's action "${x.action.title}" (${x.action.id}) does`).join('; ')}. A machine does it, so it is never a step (ORC-2007): ask for the action's run (Orrery's run_action), and its approval goes to your person, who presses Approve once, in Orrery or on the card Vantage's Inbox draws for it. Go on with your other work while it waits. Send as steps only what needs their body, their own sign-in or secret, or another human`);
}

/** Whether an open step already carries the proof a step sent again names. */
const sameProof = (q: Question, shape: QuestionShape): boolean => JSON.stringify(q.check ?? null) === JSON.stringify(shape.check ?? null) && (q.unseen ?? '') === (shape.unseen ?? '') && (q.verify ?? '') === (shape.verify ?? '') && JSON.stringify(q.watch ?? null) === JSON.stringify(shape.watch ?? null);
