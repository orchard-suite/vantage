/**
 * What an ask may be (VAN-3142, VAN-3147, VAN-3186): its title, what led
 * here, its choices with a pick and why, or words or values only the
 * person holds, and which of the few things an agent may ask it is. Each
 * refusal names the shape that passes.
 */
import { CHOICE_LINE_MAX, DETAIL_MAX, FIELDS_MAX, FIELDS_SEND, HEADER_MAX, QuestionFieldsSchema, WHY_MAX, type QuestionField } from '@vantage/mcp';
import { keysIn } from '@vantage/model';
import { tooLong } from '@vantage/model/too-long';
import { badRequest } from '../http.ts';
import { ASKS, isIdle, type Asks, type Choice, type QuestionShape } from './question-shape.ts';
import type { StartInput } from './start-ask.ts';

/** The most answers a question offers, and the longest one. */
export const OPTIONS_MAX = 8;
export const OPTION_MAX = 120;

/** A question's options, checked: two to eight distinct answers of a line each; none when it offers none. */
export function optionsOf(options: readonly string[] | undefined): readonly string[] | undefined {
  if (options === undefined || options.length === 0) return undefined;
  const out = options.map((o) => o.trim());
  if (out.length < 2 || out.length > OPTIONS_MAX) throw badRequest(`a question offers 2 to ${OPTIONS_MAX} answers, or none`);
  const rule = `each answer a question offers is one line of 1 to ${OPTION_MAX} characters`;
  const long = out.find((o) => o.length > OPTION_MAX);
  if (long !== undefined) throw badRequest(tooLong('answer', long.length, rule));
  if (out.some((o) => !o || o.includes('\n'))) throw badRequest(rule);
  if (new Set(out).size !== out.length) throw badRequest('the answers a question offers differ from each other');
  return out;
}

/** What stays stuck, and a send button's words, at their longest. */
export const LINE_MAX = 200;

/** The shape a question takes (VAN-3142), as the refusals name it. */
export const ASK_SHAPE = `header: the card's title, one plain line of at most ${HEADER_MAX} characters; why: what led here, in one to three short sentences of at most ${WHY_MAX} characters, with no line break; the question; stuck?: one line of at most ${LINE_MAX} that says what stays stuck with no answer; detail?: what only the agent who works it next needs, folded on the card; then choices: [{label, line, pick?, because?}], 2 to ${OPTIONS_MAX} (one is enough with asks: yes), none that only says nothing happens, each label one line of 1 to ${OPTION_MAX} characters and each line one line of 1 to ${CHOICE_LINE_MAX} that says what it does and costs, with exactly one pick (at least one with multi: true) whose because says in one line why you pick it; or words: true when the answer is a fact only the person holds; or fields: [{name, label, kind?, optional?, hint?}], 1 to ${FIELDS_MAX}, with send: the button's words, when the fact is values the work writes somewhere (guide#agents-on-items, VAN-3147, ORC-2007)`;

/** A choice as an asker sends it. */
export interface ChoiceInput {
  readonly label: string;
  readonly line: string;
  readonly pick?: boolean | undefined;
  readonly because?: string | undefined;
}

/** What an ask sends beside its words: the chat's question shape (VAN-3142). */
export interface AskShape {
  readonly header?: string | undefined;
  readonly why?: string | undefined;
  readonly choices?: readonly ChoiceInput[] | undefined;
  /** What stays stuck with no answer, in one line; the hub says this work waits when it is left out. */
  readonly stuck?: string | undefined;
  /** What only the agent who works it next needs: the card keeps it folded. */
  readonly detail?: string | undefined;
  readonly multi?: boolean | undefined;
  readonly words?: boolean | undefined;
  /** In place of choices and words: the values a fact only the person holds is given as (ORC-2007 point 3). Sending them is the yes. */
  readonly fields?: readonly QuestionField[] | undefined;
  /** With fields: the send button's words, which say what sending agrees to, such as "Save the recipients". */
  readonly send?: string | undefined;
  /** Which of the things an agent may ask this is (VAN-3186, ORC-2007): required of an agent. */
  readonly asks?: Asks | undefined;
  /** The ask rewords an open question in place (VAN-3147): true for the newest one the caller's side asked, or its id. */
  readonly reword?: string | true | undefined;
  /** The words are the explanation of the newest open question the caller's side asked (VAN-0014 point 7): kept on its card, and the question stays open. A step's title or id in place of true: the words explain that step: what it asks, how to do it, and why it is still needed. */
  readonly explain?: boolean | string | undefined;
  /** It is a Start card (VAN-3201): the work the item waits on, which another job owes. Its one choice, when it sends it, is what starting does, and stuck is what goes on until then. */
  readonly work?: StartInput | undefined;
}

/** Two or more lines of the question that read as a list: choices named in its words. */
const LISTED = /^\s*(?:[-*+]|\d{1,2}[.)]|[A-Ha-h][.)]|\([A-Ha-h1-9]\))\s+\S/;
export function namesChoices(q: string): boolean {
  return q.split('\n').filter((l) => LISTED.test(l)).length >= 2;
}

/** One line of 1 to `max` characters, or the refusal that names the field. */
function oneLine(what: string, v: string | undefined, rule: string, max = LINE_MAX): string {
  const t = v?.trim() ?? '';
  if (!t || t.includes('\n')) throw badRequest(`${rule}. ${ASK_SHAPE}`);
  if (t.length > max) throw badRequest(tooLong(what, t.length, ASK_SHAPE));
  return t;
}

/**
 * The ask's shape, checked (VAN-3142, VAN-3147): a header, a why-now line,
 * and choices with a pick and its reason, or words on purpose. A question
 * that lists choices in its words sends them.
 */
export function shapeOf(q: string, s: AskShape | undefined): QuestionShape {
  return { ...openingOf(s), ...answersOf(q, s) };
}

/** What every card opens and closes with: its title, what led here, what stays stuck, and what only an agent needs. */
export function openingOf(s: AskShape | undefined): Pick<QuestionShape, 'header' | 'why' | 'silent' | 'detail'> {
  const header = s?.header?.trim();
  if (!header) throw badRequest(`a question has a header: the card's title, such as "Retire the copy?". ${ASK_SHAPE}`);
  if (header.length > HEADER_MAX || header.includes('\n')) throw badRequest(header.length > HEADER_MAX ? tooLong('header', header.length, ASK_SHAPE) : ASK_SHAPE);
  const why = oneLine('why', s?.why, 'a question says what led here (why): what is wrong or at stake for its person, in one to three short sentences', WHY_MAX);
  const detail = s?.detail?.trim();
  if (detail && detail.length > DETAIL_MAX) throw badRequest(tooLong('detail', detail.length, ASK_SHAPE));
  return { header, why, ...(s?.stuck !== undefined ? { silent: oneLine('stuck', s.stuck, 'stuck says what stays stuck with no answer, in one line') } : {}), ...(detail ? { detail } : {}) };
}

/** How a person answers: choices with a pick, values, or words. */
function answersOf(q: string, s: AskShape | undefined): QuestionShape {
  const given = s?.choices ?? [];
  if (s?.fields !== undefined) {
    if (given.length || s.words || s.multi) throw badRequest(`fields go alone: no choices, words, or multi. Sending the values is the person's yes, and they may always answer in words instead. ${ASK_SHAPE}`);
    const parsed = QuestionFieldsSchema.safeParse(s.fields);
    if (!parsed.success) throw badRequest(`the fields are refused (${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}). ${ASK_SHAPE}`);
    if (new Set(parsed.data.map((f) => f.name)).size !== parsed.data.length) throw badRequest('each field has a name of its own');
    const send = s.send === undefined ? FIELDS_SEND : oneLine('send', s.send, 'send is the button\'s words, one line');
    if (send.length > OPTION_MAX) throw badRequest(tooLong('send', send.length, ASK_SHAPE));
    return { fields: parsed.data, choices: [{ label: send, line: 'Sends these values. This is your yes: the agent writes them where they belong.' }] };
  }
  if (s?.send !== undefined) throw badRequest(`send goes with fields. ${ASK_SHAPE}`);
  if (!given.length) {
    if (namesChoices(q)) throw badRequest(`the question lists choices in its words but sends none; send each as a choice with a label and a line. ${ASK_SHAPE}`);
    if (s?.multi) throw badRequest(`multi goes with choices. ${ASK_SHAPE}`);
    if (!s?.words) throw badRequest(`a question sends its choices, with your pick and why, or says words: true when the answer is a fact only the person holds; a step the person does is sent with task, never ask. ${ASK_SHAPE}`);
    return { words: true };
  }
  if (s?.words) throw badRequest(`words: true goes with no choices; a question with choices takes words anyway. ${ASK_SHAPE}`);
  const idle = given.find((c) => isIdle(c, s?.asks));
  if (idle) throw badRequest(`"${idle.label.trim()}" only says that nothing happens, and that is never a choice: a person who wants nothing now answers nothing, or snoozes the card. Leave it out, and say in stuck what stays broken or blocked until they answer. When not doing it is a real answer with an effect of its own, name the effect in the label. ${ASK_SHAPE}`);
  if (given.length < (s?.asks === 'yes' ? 1 : 2) || given.length > OPTIONS_MAX) throw badRequest(`a question offers 2 to ${OPTIONS_MAX} choices, or none. ${ASK_SHAPE}`);
  const choices = given.map((c): Choice => ({ label: c.label.trim(), line: c.line.trim(), ...(c.pick ? { pick: true as const, because: oneLine('because', c.because, `your pick says why you pick it, in one line (because), on ${c.label.trim()}`, CHOICE_LINE_MAX) } : {}) }));
  const long = choices.find((c) => c.label.length > OPTION_MAX);
  if (long) throw badRequest(tooLong('choice', long.label.length, ASK_SHAPE));
  const longLine = choices.find((c) => c.line.length > CHOICE_LINE_MAX);
  if (longLine) throw badRequest(tooLong('choice line', longLine.line.length, ASK_SHAPE));
  if (choices.some((c) => !c.label || c.label.includes('\n'))) throw badRequest(ASK_SHAPE);
  if (choices.some((c) => !c.line || c.line.includes('\n'))) throw badRequest(`every choice needs a line that says what it does and costs. ${ASK_SHAPE}`);
  if (new Set(choices.map((c) => c.label)).size !== choices.length) throw badRequest('the choices a question offers differ from each other');
  if (given.some((c) => !c.pick && c.because)) throw badRequest(`because goes on your pick only. ${ASK_SHAPE}`);
  const picks = choices.filter((c) => c.pick).length;
  if (!picks) throw badRequest(`a question marks the choice you would pick (pick: true) and says why (because); the person opens it cold. ${ASK_SHAPE}`);
  if (!s?.multi && picks > 1) throw badRequest(`a question with one answer marks one pick; send multi: true to let the person pick several. ${ASK_SHAPE}`);
  return { choices, ...(s?.multi ? { multi: true as const } : {}) };
}

/** What an agent does in place of a question that is none of the three (VAN-3186): the refusal says the fix. */
export const ASKS_RULE = 'An agent asks a person one of four things, named with asks (VAN-3186, ORC-2007): "ruling" when the work clashes with a decision record or an item, which the question names by its key; "choice" between two answers that are each the best, sent as choices; "yours" for a fact only the person holds, answered in words, or in fields when the fact is values you will write somewhere (their answer is the yes, and you write the values); "yes" for an act you can do and a rule keeps the choice of for your person, when no Orrery action does it (with one, ask for the action\'s run, and its approval goes to them): name the act, what it changes, and its undo, with the act as its choice and stuck for what goes on until they say yes, and do it yourself on their yes. A step only the person can do with their own body or sign-in is never a question: send it with task, as steps, each with its needs. Work the item cannot go on without, which another job owes, is never a question either: send it with work, as a Start card (guide#start-cards). Anything else is yours to settle, so ask nothing: leave to start, to go on, or to take the next part (go on); where an item is filed, which epic it serves, who owns it, or whether agents take it (pick, write your pick as a note on the item, and go on; the person moves it if it is wrong); and an answer with one clear pick (build your pick and note why)';

/** An agent's question is one of the three (VAN-3186 point 3): it names which, a ruling names what it clashes with, and a choice sends its choices. */
export function onlyThree(q: string, shape: AskShape | undefined): Asks {
  const asks = shape?.asks;
  if (!asks || !ASKS.includes(asks)) throw badRequest(ASKS_RULE);
  if (shape?.fields !== undefined && asks !== 'yours') throw badRequest(`fields ask for a fact only the person holds: asks yours. ${ASKS_RULE}`);
  if (asks === 'ruling' && !keysIn(q, shape?.why ?? '').length) throw badRequest(`a ruling names the record or the item the work clashes with, by its key, in the question's words. ${ASKS_RULE}`);
  if (asks === 'choice' && !shape?.choices?.length) throw badRequest(`a choice sends the answers it is between, as choices. ${ASKS_RULE}`);
  if (asks === 'yes' && !shape?.choices?.length) throw badRequest(`a yes sends the act as its choice, your pick, and no choice to leave it. ${ASKS_RULE}`);
  if (asks === 'yes' && !shape?.stuck?.trim()) throw badRequest(`a yes says what goes on until your person gives it (stuck), in one line; leaving it is never a choice. ${ASKS_RULE}`);
  return asks;
}

