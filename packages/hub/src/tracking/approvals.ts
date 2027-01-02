/**
 * The questions that ask a request's approvers (VAN-3155 point 8), kept in
 * step with who still has to say yes (approval-read.ts): one question for
 * each approver, asked as the request arrives, taken back when it no longer
 * needs their answer, and asked afresh when the request's words changed, so
 * a yes is never given to words its approver did not read. Every write to a
 * request comes through here, in its own transaction, so nobody asks twice.
 *
 * An approve is an answer and moves nothing: the accept reads it. A decline
 * is the approver's own decline of the request, with their note as its
 * public reason, in the same write as their answer.
 */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { approvalOf } from './approval-read.ts';
import type { namedBy } from './gate.ts';
import { approveQuestion } from './hub-questions.ts';
import { classOf, rootOf, type KindDef } from './kinds.ts';
import { ownerKey } from './owner.ts';
import { APPROVE, DECLINE } from './question-shape.ts';
import type { Appended } from './notify-items.ts';
import { askedEvent, asks } from './questions.ts';
import { replyAnswered } from './reply-approvals.ts';
import { typeNamed, typeTitle } from './request-types.ts';
import type { EventData, ItemState, Owner, Question } from './state.ts';
import { append, HUB } from './store.ts';
import type { Pending } from './write.ts';

type Namer = () => Promise<(x: ItemState) => ReturnType<typeof namedBy>>;

const samePeople = (a: readonly Owner[], b: readonly Owner[]): boolean => a.length === b.length && a.every((x) => b.some((y) => ownerKey(x) === ownerKey(y)));

/** Asks each approver a request still waits on, and takes back each question it no longer needs. `told` takes each question, so whoever it asks hears of it once the write is in. Answers the state after. */
export async function syncApprovals(tx: Db, orgId: string, def: KindDef, s: ItemState, namer: Namer, told: Appended[]): Promise<ItemState> {
  const open = s.questions.filter((q) => q.approval && q.approval.draft === undefined);
  if (rootOf(def) !== 'request' || s.discarded || (!open.length && !def.types?.some((t) => t.approvers))) return s;
  const now = await approvalOf(tx, def, s);
  const waits = now?.waits.filter((w) => w.to.length) ?? [];
  const asked = new Set<string>();
  for (const q of open) {
    const mine = waits.find((w) => w.who === q.approval!.who);
    if (mine && !asked.has(mine.who) && q.approval!.of === now!.of && samePeople(q.to, mine.to)) {
      asked.add(mine.who);
      continue;
    }
    const note = mine ? 'The request changed since this was asked, so it is asked again as it reads now.' : 'The request no longer waits for this answer.';
    s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'withdrawn', asked: q.id, note }, actor: HUB, key: undefined, answer: `${s.key}: withdrew a question to an approver`, named: await namer() });
  }
  const type = typeNamed(def, s.labels['type']);
  for (const w of waits.filter((x) => !asked.has(x.who))) {
    const q = approveQuestion(s.key, s.title, type ? typeTitle(type) : 'Request', type?.asks.flatMap((n) => (s.labels[n] === undefined ? [] : [{ title: def.labels.find((l) => l.name === n)?.title ?? n, value: s.labels[n]! }])) ?? [], now!.words);
    const before = s;
    const data = askedEvent(null, q.text, w.to, { ...q.shape, approval: { who: w.who, of: now!.of } });
    s = await append(tx, { orgId, itemId: s.id, before, data, actor: HUB, key: undefined, answer: `${s.key}: asked an approver`, named: await namer() });
    told.push({ before, after: s, data, actor: HUB });
  }
  return s;
}

/**
 * What an approver's answer writes beside the answer itself. Only a person
 * it asks answers it, and never the one who asked for the request. The
 * approver keeps the public view they answered from, as a watcher.
 */
export function approvalAnswered(def: KindDef, s: ItemState, q: Question, p: Principal, picked: string | undefined, words: string | undefined): { readonly marks: Partial<Extract<EventData, { type: 'answered' }>>; readonly events: Pending[]; readonly line: string } {
  if (q.approval!.draft !== undefined) return replyAnswered(s, q, p, picked, words);
  if (!asks(q, p)) throw forbidden(`${s.key} asks its approvers for this, and only they answer it`);
  if (p.userId === s.askerId) throw forbidden(`you asked for ${s.key}, and nobody approves their own request`);
  if (picked !== APPROVE && picked !== DECLINE) throw badRequest(`answer ${s.key} with ${APPROVE}, or ${DECLINE} with a note that says why; words alone decide nothing`);
  const watch: Pending[] = s.watchers.includes(p.userId) ? [] : [{ id: s.id, data: { type: 'watched', userId: p.userId } }];
  if (picked === APPROVE) return { marks: { approved: q.approval! }, events: watch, line: 'your approval is on it' };
  if (!words) throw badRequest(`a decline says why, and whoever asked for ${s.key} reads it: send the reason with it`);
  const move = def.moves.find((m) => m.from === s.state && m.label === 'decline');
  if (!move) throw new HttpError(409, `${s.key} is ${s.state}, which nobody can decline any more`, { say: 'The team took it on already, so it cannot be declined. Nothing starts again without your approval.' });
  return { marks: {}, events: [{ id: s.id, data: { type: 'moved', from: s.state, to: move.to, class: classOf(def, move.to)!, note: words, audience: 'public' }, move }, ...watch], line: 'it is declined, and whoever asked for it reads your reason' };
}
