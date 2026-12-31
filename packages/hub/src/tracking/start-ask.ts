/**
 * A Start card (VAN-3201): an agent stuck on work that belongs to another
 * job asks for it on the item it blocks, with the new item's title, its
 * "done when" lines, and the template that makes it. The card is a
 * question (VAN-3137), so the item waits on its person and keeps the run
 * that asked as its waiter (ORC-1021); it files nothing. The hub writes its
 * choices, so every Start card reads the same.
 */
import { tooLong, WRITTEN_TITLE_MAX } from '@vantage/model/too-long';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { badRequest } from '../http.ts';
import { keepTitles } from '../writing/title.ts';
import { NOT_NOW, START, type QuestionShape, type StartAsk } from './question-shape.ts';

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
export const START_SHAPE = `work: {title, done, template?}: the new item's title in one line of at most ${START_TITLE_MAX} characters, 1 to ${START_DONE_MAX} "done when" lines of at most ${LINE_MAX} characters each, and the agent template that makes it by name; with why, one line that says why this item cannot go on without it (guide#start-cards)`;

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

/** A Start card's shape: the hub's own header and choices, the asker's why, and the work. It asks for a step only the person can do: start work (VAN-3200). */
export function startShapeOf(key: string, why: string | undefined, w: StartInput): QuestionShape {
  const start = startAskOf(w);
  const reason = line('why', why, LINE_MAX);
  return {
    header: 'Start new work',
    why: reason,
    choices: [
      { label: START, line: `Files "${start.title}", makes ${key} wait on it, and starts it${start.template ? ` on ${start.template}` : ''}.`, pick: true, because: `${key} cannot go on without it.` },
      { label: NOT_NOW, line: `Files nothing. ${key} goes on without it.` },
    ],
    asks: 'yours',
    start,
  };
}

/** The body of the item a Start card files: its "done when" lines, where the hub reads them as its criteria. */
export const startBody = (s: StartAsk, from: string): string => `Asked for on ${from}, which waits on it.\n\n## Done when\n\n${s.done.map((d) => `- ${d}`).join('\n')}\n`;

/** A Start card's work with its title as the hub keeps an agent's: the press files the item under it (VAN-3150). */
export async function keepStart(ctx: AppContext, p: Principal, from: string, w: StartInput): Promise<StartInput> {
  const done = (w.done ?? []).map((d) => d.replace(/^\s*[-*]\s+/, ''));
  return { ...w, title: (await keepTitles(ctx, p, [w.title], 'change', startBody({ title: w.title ?? '', done }, from))).titles[0] };
}
