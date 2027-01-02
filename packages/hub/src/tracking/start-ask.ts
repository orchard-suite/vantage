/**
 * A Start card (VAN-3201): an agent stuck on work that belongs to another
 * job asks for it on the item it blocks, with the new item's title, its
 * "done when" lines, and the template that makes it. The card is a
 * question (VAN-3137), so the item waits on its person and keeps the run
 * that asked as its waiter (ORC-1021); it files nothing. Its asker says in
 * plain words what starting does and what leaving it means; the two answers
 * behind those words are the same on every Start card.
 */
import { CHOICE_LINE_MAX } from '@vantage/mcp';
import { tooLong, WRITTEN_TITLE_MAX } from '@vantage/model/too-long';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { badRequest } from '../http.ts';
import { keepTitles } from '../writing/title.ts';
import { NOT_NOW, START, type Choice, type QuestionShape, type StartAsk } from './question-shape.ts';
import { openingOf, OPTION_MAX, type AskShape, type ChoiceInput } from './ask-shape.ts';

/** The most "done when" lines a Start card carries, and the longest title. */
export const START_DONE_MAX = 12;
export const START_TITLE_MAX = WRITTEN_TITLE_MAX;
const LINE_MAX = 200;

/** What a Start card asks with, as an asker sends it. */
export interface StartInput {
  readonly title?: string | undefined;
  readonly done?: readonly string[] | undefined;
  readonly template?: string | undefined;
}

/** The shape of a Start card, as the refusals name it. */
export const START_SHAPE = `work: {title, done, template?}: the new item's title in one line of at most ${START_TITLE_MAX} characters, 1 to ${START_DONE_MAX} "done when" lines of at most ${LINE_MAX} characters each, and the agent template that makes it by name; with header, why, and ask as on any question, stuck and detail when they help, and choices, when you send them, two: the first starts the work, your pick with its because, and the second leaves it (guide#start-cards)`;

const line = (what: string, v: string | undefined, max: number): string => {
  const t = v?.trim() ?? '';
  if (!t || t.includes('\n')) throw badRequest(`a Start card's ${what} is one line. ${START_SHAPE}`);
  if (t.length > max) throw badRequest(tooLong(what, t.length, START_SHAPE));
  return t;
};

/** The work a Start card carries, checked; a person's edits on the press go through the same check. */
export function startAskOf(w: StartInput): StartAsk {
  const title = line('title', w.title, START_TITLE_MAX);
  const done = (w.done ?? []).map((d) => line('"done when" line', d.replace(/^\s*[-*]\s+/, ''), LINE_MAX));
  if (!done.length || done.length > START_DONE_MAX) throw badRequest(`a Start card says when its work is done, in 1 to ${START_DONE_MAX} lines. ${START_SHAPE}`);
  const template = w.template?.trim();
  if (template !== undefined && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(template)) throw badRequest(`a Start card names its template by name, such as deck-writer. ${START_SHAPE}`);
  return { title, done, ...(template ? { template } : {}) };
}

/** A Start card's two choices when its asker sends none: what starting does, and what leaving it means. */
export const PLAIN_CHOICES: readonly [Choice, Choice] = [
  { label: START, line: 'An agent does the other work first. Then this work goes on by itself.', pick: true, because: 'this work cannot be finished without it.' },
  { label: NOT_NOW, line: 'Nothing new starts, and this work goes on without it.' },
];

/** A Start card's choices: the asker's words for starting and for leaving it, on the two answers every Start card takes. */
function startChoices(sent: AskShape['choices']): readonly Choice[] {
  if (!sent) return PLAIN_CHOICES;
  const [go, leave] = sent;
  if (sent.length !== 2 || !go!.pick || leave!.pick) throw badRequest(`a Start card's choices are two: the first starts the work and is your pick, the second leaves it. ${START_SHAPE}`);
  const said = (c: ChoiceInput, label: string): Choice => ({ label, says: line('choice', c.label, OPTION_MAX), line: line('choice line', c.line, CHOICE_LINE_MAX) });
  return [{ ...said(go!, START), pick: true, because: line('because', go!.because, CHOICE_LINE_MAX) }, said(leave!, NOT_NOW)];
}

/** A Start card's shape: the asker's own title, what led here, and the work. It asks for a step only the person can do: start work (VAN-3200). */
export function startShapeOf(s: AskShape, w: StartInput): QuestionShape {
  return { ...openingOf(s), choices: startChoices(s.choices), asks: 'yours', start: startAskOf(w) };
}

/** The body of the item a Start card files: what led to it, its "done when" lines, where the hub reads them as its criteria, and what only its builder needs. */
export const startBody = (s: StartAsk, from: string, card: Pick<QuestionShape, 'why' | 'detail'> = {}): string =>
  `${card.why ? `${card.why}\n\n` : ''}Asked for on ${from}, which waits on it.\n\n## Done when\n\n${s.done.map((d) => `- ${d}`).join('\n')}\n${card.detail ? `\n## For the agent\n\n${card.detail}\n` : ''}`;

/** A Start card's work with its title as the hub keeps an agent's: the press files the item under it (VAN-3150). */
export async function keepStart(ctx: AppContext, p: Principal, from: string, w: StartInput, why?: string): Promise<StartInput> {
  const done = (w.done ?? []).map((d) => d.replace(/^\s*[-*]\s+/, ''));
  return { ...w, title: (await keepTitles(ctx, p, [w.title], 'change', startBody({ title: w.title ?? '', done }, from, why ? { why } : {}))).titles[0] };
}
