/**
 * A question is a fact on an item, never a state (VAN-3137). Asking adds
 * an `asked` event and answering an `answered` one; neither moves the
 * item, so it keeps its state, its place in the order, and its proof
 * moves while a person thinks. Any kind asks, in any state. The open
 * questions fold onto the item, and the Desk, the queue, the turn, and
 * the waiting fact read them there.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { randomId } from '../crypto.ts';
import { rootOf, type KindDef } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { NOTE_MAX, QUESTION_MAX, type EventData, type ItemState, type Owner, type Question } from './state.ts';
import { findItem, requireNotManaged, requireWorker } from './access.ts';
import { requirePerson } from './apps.ts';
import { append, HUB } from './store.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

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

/** A Markdown link with its name, which a question may carry; any other web address in it is bare. */
const NAMED_LINK = /\[[^\]\n]+\]\(\s*<?https?:\/\/[^)\s]+>?(?:\s+"[^"]*")?\s*\)/g;

/** A question a person reads on the Desk is short and shaped, and names its links (VAN-0009); the refusal names the topic that says how. */
export function plainQuestion(q: string): void {
  if (q.length > QUESTION_MAX) throw badRequest(tooLong('question', q.length, `a question is at most ${QUESTION_MAX} characters: the ask in bold with its link, what it does, its risk, and what happens next, in short paragraphs; put the detail in a note or a file (guide#writing-for-a-person)`));
  if (/https?:\/\//.test(q.replace(NAMED_LINK, ''))) throw badRequest('a question names each link, as [the dashboard](https://...), never a bare address (guide#writing-for-a-person)');
}

/** A run in the catalog, by its page or its link target. */
const CATALOG_RUN = /\/actions\/runs\/[A-Za-z0-9_-]+|\brun:[a-z][a-z0-9-]*#[A-Za-z0-9_-]+/;

/** An approval or a run in the catalog is waited on, never asked about (ORC-1019): the person decides it once, where it is. */
export function refuseRunQuestion(q: string): void {
  if (CATALOG_RUN.test(q)) throw badRequest('a question may not ask a person to decide a run in the catalog: link the item waits-on run:<catalog>#<id> and let it go; the person decides the run in their Inbox, and the item goes on when it ends (guide#waiting-on-a-run)');
}

/** Whom a question on the item asks: a request's asker (VAN-3029); else its owner; else whoever asked for it; else the person the asker acts for, when one does. */
export function askedOf(def: KindDef, s: Pick<ItemState, 'askerId' | 'owner'>, asker?: string): Owner[] {
  if (rootOf(def) === 'request' && s.askerId) return [{ kind: 'user', id: s.askerId }];
  if (s.owner) return [s.owner];
  if (s.askerId) return [{ kind: 'user', id: s.askerId }];
  return asker ? [{ kind: 'user', id: asker }] : [];
}

/** Whether a question asks this person, by name or by a team of theirs. */
export const asks = (q: Pick<Question, 'to'>, who: { readonly userId: string; readonly teamIds: readonly string[] }): boolean => q.to.some((o) => (o.kind === 'user' ? o.id === who.userId : who.teamIds.includes(o.id)));

/** The open question that asks this person, newest first; any open one when none asks them by name. */
export function questionFor(s: Pick<ItemState, 'questions'>, who: { readonly userId: string; readonly teamIds: readonly string[] }): Question | undefined {
  const open = [...s.questions].reverse();
  return open.find((q) => asks(q, who)) ?? open[0];
}

/** The question an item waits on, and the answers it offers. */
export function questionOf(s: Pick<ItemState, 'questions'>): { readonly note: string; readonly options: readonly string[] } | undefined {
  const q = s.questions.at(-1);
  return q ? { note: q.text, options: q.options ?? [] } : undefined;
}

/** The `asked` event a question makes, from the principal that asks. */
function askedEvent(p: Pick<Principal, 'userId' | 'agent' | 'run'> | null, text: string, to: readonly Owner[], options?: readonly string[]): Extract<EventData, { type: 'asked' }> {
  return { type: 'asked', id: randomId(), text, ...(options ? { options } : {}), to, by: p?.userId ?? null, ...(p?.agent ? { agent: p.agent.id } : {}), ...(p?.run ? { run: p.run } : {}) };
}

/**
 * Asks a person on the item (VAN-3137): any kind, in any state, with the
 * answers it offers when it offers some (VAN-3065). It moves nothing. The
 * item reads as waiting on the person it asks until they answer.
 */
export async function ask(ctx: AppContext, p: Principal, ref: string, question: string, key: string | undefined, options?: readonly string[]): Promise<WriteAnswer> {
  requirePerson(p, 'asking on an item');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const q = question.trim();
  if (!q) throw badRequest('a question has words');
  plainQuestion(q);
  refuseRunQuestion(q);
  const offered = optionsOf(options);
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  // Whoever may work the item may ask on it; the triage agent asks on what waits on it (VAN-3134).
  if (!f.caller.job) requireWorker(f, members);
  if (f.item.class === 'done') throw new HttpError(409, `${f.item.key} is done; ask on the work that goes on, or reopen it first`);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const to = askedOf(def, s, p.userId);
    const data = askedEvent(p, q, to, offered);
    return { events: [{ id: s.id, data }], line: `${s.key} asks a person${offered ? `: ${offered.join(', ')}` : ''}; it stays in ${s.state} and waits on their answer`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
}

/** The hub asks on an item in its own write, as no person (a catalog run that failed, VANR-380; a waiting state retired, VAN-3137). Answers the state after, or the state before when it asks nobody. */
export async function hubAsks(tx: Db, orgId: string, before: ItemState, def: KindDef, text: string, named: (s: ItemState) => ReturnType<typeof namedBy>, options?: readonly string[], asker?: Pick<Principal, 'userId' | 'agent' | 'run'> | null): Promise<ItemState> {
  return hubAsksOf(tx, orgId, before, askedOf(def, before, asker?.userId), text, named, options, asker);
}

/** The hub asks the people named on the item, in its own write; the state before when it names nobody. */
export async function hubAsksOf(tx: Db, orgId: string, before: ItemState, to: readonly Owner[], text: string, named: (s: ItemState) => ReturnType<typeof namedBy>, options?: readonly string[], asker?: Pick<Principal, 'userId' | 'agent' | 'run'> | null): Promise<ItemState> {
  if (!to.length) return before;
  return append(tx, { orgId, itemId: before.id, before, data: askedEvent(asker ?? null, text.slice(0, QUESTION_MAX), to, options), actor: HUB, key: undefined, answer: `${before.key}: asked its person`, named });
}

/**
 * A person answers a question open on the item: with one of the answers it
 * offers, with words, or both. It clears the question and moves nothing;
 * the item's holder hears it, and a run that waits on it goes on.
 */
export async function answerQuestion(ctx: AppContext, p: Principal, ref: string, input: { readonly option?: string | undefined; readonly text?: string | undefined; readonly question?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  if (isAgent(p) || p.module) throw forbidden('a person answers a question; an agent asks one');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const words = input.text?.trim() || undefined;
  if (!input.option && !words) throw badRequest('an answer picks one of the answers offered (option), or says words (text), or both');
  if (words && words.length > NOTE_MAX) throw badRequest(tooLong('answer', words.length, `an answer is at most ${NOTE_MAX} characters; attach a longer text as a file`));
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const q = input.question ? s.questions.find((x) => x.id === input.question) : questionFor(s, p);
    if (!q) throw new HttpError(409, input.question ? `${s.key} has no open question ${input.question}` : `${s.key} has no open question; write a note instead`);
    const owns = s.owner ? (s.owner.kind === 'user' ? s.owner.id === p.userId : p.teamIds.includes(s.owner.id)) : false;
    if (!asks(q, p) && !owns && f.caller.role !== 'author') throw forbidden(`${s.key}'s question asks someone else; its owner, the people it asks, and the people who write its space answer it`);
    if (input.option !== undefined && !(q.options ?? []).includes(input.option)) throw badRequest(`${s.key}'s question offers ${q.options?.length ? q.options.join(', ') : 'no answers to pick; answer it in words'}`);
    const data: EventData = { type: 'answered', asked: q.id, ...(input.option !== undefined ? { answer: input.option } : {}), ...(words ? { text: words } : {}) };
    return { events: [{ id: s.id, data }], line: `${s.key} answered${input.option ? `: ${input.option}` : ''}; it stays in ${s.state}`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
}

/** Whether the caller is the side that asked: the one who asked, an agent acting for that person, or, for a question the hub asked, the item's owner and their agents, for whom the hub asked it. */
function askingSide(q: Question, s: Pick<ItemState, 'owner'>, p: Pick<Principal, 'userId' | 'teamIds'>): boolean {
  if (q.by) return q.by === p.userId;
  return s.owner ? (s.owner.kind === 'user' ? s.owner.id === p.userId : p.teamIds.includes(s.owner.id)) : false;
}

/**
 * The side that asked withdraws an open question it no longer needs
 * (VAN-3137): the fact that settles it landed, or it was asked in error.
 * It answers nothing and picks no option; it clears the question, says
 * why, and tells the people it asked and the item's holder. Any state.
 */
export async function withdrawQuestion(ctx: AppContext, p: Principal, ref: string, input: { readonly note: string; readonly question?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const note = input.note.trim();
  if (!note) throw badRequest('a withdrawal says why in a note: the fact that settled the question, or that it was asked in error');
  if (note.length > NOTE_MAX) throw badRequest(tooLong('note', note.length, `a withdrawal's note is at most ${NOTE_MAX} characters`));
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const mine = [...s.questions].reverse().filter((q) => askingSide(q, s, p));
    const q = input.question ? s.questions.find((x) => x.id === input.question) : mine[0];
    if (!q) throw new HttpError(409, input.question ? `${s.key} has no open question ${input.question}` : `${s.key} has no open question your side asked`);
    if (!askingSide(q, s, p)) throw forbidden(`${s.key}'s question was asked by someone else; only the side that asked withdraws it, and only the person it asks answers it`);
    const data: EventData = { type: 'withdrawn', asked: q.id, note };
    return { events: [{ id: s.id, data }], line: `${s.key} withdrew its question; it stays in ${s.state}`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
}

/** A question that parked an item in a state, before a question was a fact (VAN-3137): the state it was asked in, its words and answers, and who asked. */
export interface Parked {
  readonly from: string;
  readonly note: string;
  readonly options?: readonly string[] | undefined;
  readonly by: Pick<Principal, 'userId' | 'agent'> | null;
}

/** The question that parked the item in this state: its newest move, when that move led here and asked. */
export async function parkedIn(tx: Db, itemId: string, state: string): Promise<Parked | undefined> {
  const e = (await tx.query<{ data: EventData; actor_id: string | null; agent_id: string | null }>("select data, actor_id, agent_id from item_events where item_id = $1 and type = 'moved' order by position desc limit 1", [itemId]))[0];
  const d = e?.data;
  if (!d || d.type !== 'moved' || !d.question || d.to !== state || !d.note) return undefined;
  return { from: d.from, note: d.note, options: d.options, by: e.actor_id ? { userId: e.actor_id, ...(e.agent_id ? { agent: { id: e.agent_id, label: '' } } : {}) } : null };
}

/** Asks a parked question again on the item in its new state, as the person and agent who asked it. Answers the state after. */
export function carryQuestion(tx: Db, orgId: string, after: ItemState, parked: Parked, def: KindDef, named: (s: ItemState) => ReturnType<typeof namedBy>): Promise<ItemState> {
  return hubAsks(tx, orgId, after, def, parked.note, named, parked.options, parked.by);
}
