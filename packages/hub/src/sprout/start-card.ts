/**
 * The press on a Start card (VAN-3201, ORC-0069 points 3 and 4). An agent
 * stuck on work another job owes raises the card on the item it blocks;
 * the card files nothing. Its person changes any line, then presses Start,
 * and that one act files the item from the card's lines, makes the item
 * the card sits on wait on it, starts it on the template the card names,
 * and answers the card. Start on a day does the same, and puts the new
 * item in a plan that starts that day in place of starting it. The asking run is the waiting item's waiter, so the
 * session that asked resumes once the new work is done (ORC-1021).
 */
import type { AppContext } from '../context.ts';
import { withRequired } from '../tracking/labels.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { forbidden, HttpError } from '../http.ts';
import { randomId } from '../crypto.ts';
import { rootOf } from '../tracking/kinds.ts';
import { findReadable, requireNotStake, type Found } from '../tracking/access.ts';
import { kindsFor } from '../tracking/read.ts';
import { link } from '../tracking/link-write.ts';
import { answerQuestion, mayAnswer, questionFor } from '../tracking/questions.ts';
import { START, type StartAsk } from '../tracking/question-shape.ts';
import { startAskOf, startBody, type StartInput } from '../tracking/start-ask.ts';
import type { CommentPicture } from '../page-comments/contract.ts';
import type { Question } from '../tracking/state.ts';
import { put, repeat, type WriteAnswer } from '../tracking/write.ts';
import type { StartCard } from '../tracking/questions.ts';
import { usableTemplates } from '../templates/usable.ts';
import { personalWorkspace } from '../text/workspace-at.ts';
import { checkPick, putOff, type DayPick } from '../tracking/plan-day.ts';
import { startOnItem } from './item-start.ts';

/** An answer to an item's question, as the answer route takes it; on a Start card, the person's changes to its work go with Start. */
export interface CardAnswer {
  readonly option?: string | undefined;
  readonly options?: readonly string[] | undefined;
  readonly text?: string | undefined;
  readonly question?: string | undefined;
  readonly values?: Readonly<Record<string, string>> | undefined;
  readonly pictures?: readonly CommentPicture[] | undefined;
  readonly start?: (StartInput & { readonly on?: DayPick | undefined }) | undefined;
}

/** Answers an item's question: Start on a Start card is the person's act that files and starts its work; any other answer is an answer. */
export async function answerCard(ctx: AppContext, p: Principal, ref: string, input: CardAnswer, key: string | undefined): Promise<WriteAnswer> {
  const { start, ...answer } = input;
  if (isAgent(p) || p.module) return answerQuestion(ctx, p, ref, answer, key);
  const f = await findReadable(ctx, p, ref);
  const q = input.question ? f.item.questions.find((x) => x.id === input.question) : questionFor(f.item, p);
  if (!q?.start || input.option !== START) {
    if (start) throw new HttpError(400, `start goes with ${START} on a Start card`);
    return answerQuestion(ctx, p, ref, answer, key);
  }
  requireNotStake(f);
  if (f.publicly) throw forbidden(`starting work is for the people who read ${f.item.key} whole`);
  return pressStart(ctx, p, f, { ...q, start: q.start }, startAskOf({ title: start?.title ?? q.start.title, done: start?.done ?? q.start.done, template: start?.template ?? q.start.template }), start?.on, input.text, key);
}

/** Where the card's work is filed: in the list of the item it sits on, else, where its person may not add to that list, in their own tasks, which no plan starts, so work with a day is never filed there. Answers its key. */
async function fileWork(ctx: AppContext, p: Principal, f: Found, card: Pick<Question, 'why' | 'detail'>, work: StartAsk, day: boolean, key: string): Promise<string> {
  const item = { title: work.title, body: startBody(work, f.item.key, card), owner: 'me', ...(f.item.scope ? { scope: f.item.scope } : {}) };
  try {
    return (await put(ctx, p, { kind: f.kind.address, ...item, labels: withRequired(f.kind.definition, {}) }, key)).key;
  } catch (err) {
    if (!(err instanceof HttpError) || err.status !== 403) throw err;
  }
  if (day) throw new HttpError(409, `${f.item.key}'s list takes no new item from you, and your own tasks take no start day. Press Start to start it now`);
  const own = await personalWorkspace(ctx, p, 'author');
  const tasks = (await kindsFor(ctx, p)).find((k) => k.workspace_id === own.id && rootOf(k.definition) === 'task');
  if (!tasks) throw new HttpError(409, `${f.item.key}'s list takes no new item from you, and your own space keeps no task list to file it in`);
  return (await put(ctx, p, { kind: tasks.address, ...item, labels: withRequired(tasks.definition, {}) }, key)).key;
}

/** The press: file the work, make the card's item wait on it, start it, and answer the card, each write keyed from the press so a press sent twice files once. */
async function pressStart(ctx: AppContext, p: Principal, f: Found, q: Question & { readonly start: StartAsk }, work: StartAsk, on: DayPick | undefined, words: string | undefined, key: string | undefined): Promise<WriteAnswer> {
  if (!mayAnswer({ item: f.item, caller: f.caller }, q, p)) throw forbidden(`${f.item.key}'s Start card asks someone else; its owner, the people it asks, and the people who write its space press Start`);
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const k = key ?? randomId();
  if (on) await checkPick(ctx, p, on);
  const made = await fileWork(ctx, p, f, q, work, !!on, `${k}:file`);
  // The wait comes before the answer, so the run that asked stays waiting from the card to the new work, and wakes only when it is done.
  await link(ctx, p, f.item.key, { rel: 'waits-on', target: made }, `${k}:wait`);
  let started: string;
  try {
    started = `${(on ? await putOff(ctx, p, made, on, `${k}:day`, { ...(work.template ? { seat: work.template } : {}), ...(q.silent ? { stuck: q.silent } : {}) }) : await startOnItem(ctx, p, made, work.template ? { template: work.template } : {})).line}.`;
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    started = `It ${on ? 'has no start day yet' : 'did not start by itself'}: ${err.message.replace(/\.$/, '')}. Start it from its page.`;
  }
  const said = `"${work.title}" (${made}) is new work now, and this waits until it is done. ${started}`;
  ctx.log.info('start-card.pressed', { item: f.item.key, made, template: work.template ?? null, ...(on ? { day: on.on } : {}) });
  const a = await answerQuestion(ctx, p, f.item.key, { question: q.id, option: START, text: words ? `${said}\n\n${words}` : said }, key);
  return { ...a, line: said, key: made };
}

/** A Start card as its reader sees it: the work, the templates they may start it on, and the list it is filed in. */
export async function startCardOf(ctx: AppContext, p: Principal, f: Found, start: StartAsk): Promise<StartCard> {
  return { ...start, templates: (await usableTemplates(ctx, p)).map((t) => ({ name: t.name, title: t.title })), lands: f.kind.name };
}
