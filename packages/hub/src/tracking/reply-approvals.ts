/**
 * Who a reply waits on before a person may send it (VAN-3163 point 4). A
 * request's type may name who approves its public replies. Each is asked
 * as soon as a draft stands, and reads the draft and the request's public
 * words alone. A yes is given to words: change them, and it is asked again.
 *
 * A no holds the draft with its reason until someone changes its words. It
 * never declines the request. Nothing is stored beside the answers.
 */
import { createHash } from 'node:crypto';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, forbidden } from '../http.ts';
import { listed, saidYes, type AwaitedApprover } from './approval-read.ts';
import { publicBody, type NoteFile } from './audience.ts';
import type { namedBy } from './gate.ts';
import { replyQuestion } from './hub-questions.ts';
import { rootOf, type KindDef } from './kinds.ts';
import { AUDIENCE_NOW, EDITED, NEWER, noteText, UNRETRACTED } from './note-sql.ts';
import type { Appended } from './notify-items.ts';
import { ownerKey } from './owner.ts';
import { APPROVE, DECLINE } from './question-shape.ts';
import { askedEvent, asks } from './questions.ts';
import { typeNamed } from './request-types.ts';
import type { EventData, ItemState, Owner, Question } from './state.ts';
import { append, HUB } from './store.ts';
import type { Pending } from './write.ts';

/** A reply that waits for a person's Send, as it reads now. */
export interface Draft {
  /** The note's id. */
  readonly note: number;
  readonly text: string;
  readonly files: readonly NoteFile[];
  readonly data: EventData;
  readonly actorId: string | null;
  /** An agent wrote it. */
  readonly byAgent: boolean;
}

/** SQL: event `e` is a reply that waits for a Send: a draft nobody sent, threw away, or wrote again. */
export const STANDING_DRAFT = (e: string): string => `(${e}.type in ('noted', 'moved') and ${e}.data ? 'draft' and ${UNRETRACTED(e)} and ${NEWER(e)} is null and ${AUDIENCE_NOW(e)} is distinct from 'public')`;

/** The drafts that stand on a request, oldest first. */
export async function draftsOn(db: Db, itemId: string): Promise<Draft[]> {
  const rows = await db.query<{ position: string; data: EventData; actor_id: string | null; agent_id: string | null; edited: string | null; files: NoteFile[] | null }>(
    `select e.position, e.data, e.actor_id, e.agent_id, ${EDITED('e')} as edited, (select x.data -> 'files' from item_events x where x.item_id = e.item_id and x.type = 'note-edited' and (x.data ->> 'note')::bigint = e.position and x.data ? 'files' order by x.position desc limit 1) as files
       from item_events e where e.item_id = $1 and ${STANDING_DRAFT('e')} order by e.position`,
    [itemId],
  );
  return rows.map((r) => ({ note: Number(r.position), text: r.edited ?? noteText(r.data) ?? '', files: r.files ?? (r.data.type === 'noted' ? (r.data.files ?? []) : []), data: r.data, actorId: r.actor_id, byAgent: r.agent_id !== null }));
}

/** Where a draft stands with the approvers its request's type names. */
export interface ReplyApproval {
  readonly of: string;
  readonly waits: readonly AwaitedApprover[];
  readonly approved: readonly string[];
  /** The approver who said no to the words as they read now, and why. */
  readonly refused?: { readonly who: string; readonly why: string };
}

const digest = (d: Pick<Draft, 'note' | 'text' | 'files'>): string => createHash('sha256').update(JSON.stringify([d.note, d.text, d.files.map((f) => f.id).sort()])).digest('hex').slice(0, 24);

/** Where a draft stands with its approvers; undefined when its request's type names none. */
export async function replyApproval(db: Db, def: KindDef, s: ItemState, d: Pick<Draft, 'note' | 'text' | 'files'>): Promise<ReplyApproval | undefined> {
  const list = typeNamed(def, s.labels['type'])?.replyApprovers;
  if (!list?.length) return undefined;
  const of = digest(d);
  const [said, no] = await Promise.all([
    saidYes(db, def, s, list, of),
    maybe<{ name: string | null; why: string | null }>(db, "select coalesce(u.email, u.display_name) as name, e.data ->> 'text' as why from item_events e left join users u on u.id = e.actor_id where e.item_id = $1 and e.type = 'answered' and e.data -> 'refused' ->> 'of' = $2 order by e.position desc limit 1", [s.id, of]),
  ]);
  return { of, waits: said.waits, approved: said.approved, ...(no ? { refused: { who: no.name ?? 'An approver', why: no.why ?? '' } } : {}) };
}

/** Whether a draft may be sent as far as its approvers go. */
export const replyApproved = (a: ReplyApproval | undefined): boolean => !a || (!a.refused && !a.waits.length);

/** What a held draft waits for, in whole sentences; undefined when its approvers hold nothing. */
export function replyWaits(a: ReplyApproval | undefined): string | undefined {
  if (!a || replyApproved(a)) return undefined;
  if (a.refused) return `${a.refused.who} said no: ${a.refused.why} Change the words, and its approvers are asked again.`;
  const names = (b: AwaitedApprover['blocked']): string[] => a.waits.filter((w) => w.blocked === b).map((w) => w.name);
  const [left, unknown, blank] = [names(undefined), names('unknown'), names('blank')];
  return [
    ...(left.length ? [`It waits for ${listed(left)} to approve it.`] : []),
    ...(unknown.length ? [`Its type names ${listed(unknown)} as an approver of its replies, whom this hub does not know, so the team has to name someone else.`] : []),
    ...(blank.length ? [`${listed(blank)} ${blank.length === 1 ? 'is' : 'are'} blank, and a reply needs the approval of whoever is named there.`] : []),
    ...(names('asker').length ? ['Its only approver is the person who asked, so the team has to name someone else.'] : []),
  ].join(' ');
}

const samePeople = (a: readonly Owner[], b: readonly Owner[]): boolean => a.length === b.length && a.every((x) => b.some((y) => ownerKey(x) === ownerKey(y)));

/** Asks each approver a draft still waits on, and takes back each question whose draft was sent, thrown away, or changed. Answers the state after. */
export async function syncReplies(tx: Db, orgId: string, def: KindDef, s: ItemState, namer: () => Promise<(x: ItemState) => ReturnType<typeof namedBy>>, told: Appended[]): Promise<ItemState> {
  const open = s.questions.filter((q) => q.approval?.draft !== undefined);
  if (rootOf(def) !== 'request' || s.discarded || (!open.length && !typeNamed(def, s.labels['type'])?.replyApprovers)) return s;
  const due = (await Promise.all((await draftsOn(tx, s.id)).map(async (d) => ({ d, a: await replyApproval(tx, def, s, d) })))).flatMap(({ d, a }) => (a && !a.refused ? a.waits.filter((w) => w.to.length).map((w) => ({ d, of: a.of, w })) : []));
  const asked = new Set<(typeof due)[number]>();
  for (const q of open) {
    const mine = due.find((x) => !asked.has(x) && x.of === q.approval!.of && x.w.who === q.approval!.who && samePeople(q.to, x.w.to));
    if (mine) {
      asked.add(mine);
      continue;
    }
    const again = due.some((x) => x.d.note === q.approval!.draft && x.w.who === q.approval!.who);
    s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'withdrawn', asked: q.id, note: again ? 'The reply changed since this was asked, so it is asked again as it reads now.' : 'The reply no longer waits for this answer.' }, actor: HUB, key: undefined, answer: `${s.key}: withdrew a question to an approver of a reply`, named: await namer() });
  }
  const left = due.filter((x) => !asked.has(x));
  if (!left.length) return s;
  const words = publicBody(s.bodyId ? ((await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [s.bodyId]))?.text ?? '') : '').trim();
  for (const { d, of, w } of left) {
    const q = replyQuestion(s.key, s.title, { text: d.text, files: d.files.map((f) => f.name) }, words);
    const before = s;
    const data = askedEvent(null, q.text, w.to, { ...q.shape, approval: { who: w.who, of, draft: d.note } });
    s = await append(tx, { orgId, itemId: s.id, before, data, actor: HUB, key: undefined, answer: `${s.key}: asked an approver of a reply`, named: await namer() });
    told.push({ before, after: s, data, actor: HUB });
  }
  return s;
}

/** What an approver's answer on a draft writes beside the answer itself: a yes to its words, or a no that holds it. */
export function replyAnswered(s: ItemState, q: Question, p: Principal, picked: string | undefined, words: string | undefined): { readonly marks: Partial<Extract<EventData, { type: 'answered' }>>; readonly events: Pending[]; readonly line: string } {
  if (!asks(q, p)) throw forbidden(`${s.key} asks the approvers of its replies for this, and only they answer it`);
  if (p.userId === s.askerId) throw forbidden(`you asked for ${s.key}, and nobody approves the reply to their own request`);
  if (picked !== APPROVE && picked !== DECLINE) throw badRequest(`answer ${s.key} with ${APPROVE}, or ${DECLINE} with a note that says why; words alone decide nothing`);
  if (picked === DECLINE && !words) throw badRequest('a no says why, and the team reads it: send the reason with it');
  const events: Pending[] = s.watchers.includes(p.userId) ? [] : [{ id: s.id, data: { type: 'watched', userId: p.userId } }];
  return picked === APPROVE ? { marks: { approved: q.approval! }, events, line: 'your approval is on the reply' } : { marks: { refused: q.approval! }, events, line: 'the reply does not go out as it reads, and the team reads your reason' };
}
