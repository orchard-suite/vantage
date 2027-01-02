/**
 * Edit or retract a note on an item (VAN-3006). A note is never rewritten
 * in place: an edit is a `note-edited` event that names the note by its
 * event's position and keeps what it said before, and a retraction is a
 * `note-retracted` event that takes it out of the notes, the item page,
 * and every count. On a request, who a note is for changes the same way,
 * by a `note-audience` event (VAN-3155). The history keeps all three, with who made them. The note's
 * author, the item's owner, the owner of its kind's workspace, or a Platform
 * admin may change a note; anyone else is refused.
 */
import { isAsker } from './asker-shape.ts';
import { overrides } from '../roles.ts';
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { findReadable, requireNotManaged, requireNotStake, type Found } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { answersAsker } from './audience-rule.ts';
import type { Audience, AudienceEvent, NoteFile } from './audience.ts';
import { isOwner } from './owner.ts';
import { publicLog } from './public-log.ts';
import { publicNotes, readerOfPublic } from './public-view.ts';
import { byHand, notSent } from './reply-hold.ts';
import { isRequest } from './risk.ts';
import { NOTE_MAX, type EventData, type ItemState } from './state.ts';
import { namedOthers } from './note-names.ts';
import { AUDIENCE_NOW, EDITED, NEWER, NOTE_EVENT, noteText, UNRETRACTED } from './note-sql.ts';
import { embedsOf } from './note-write.ts';
import { actorOf, commit, repeat, type WriteAnswer } from './write.ts';

interface Target {
  readonly position: number;
  readonly actorId: string | null;
  readonly data: EventData;
  readonly text: string;
  /** The files it names now. */
  readonly files: readonly NoteFile[];
  readonly retracted: boolean;
  /** The newer note that took its place, by id. */
  readonly newer: number | null;
}

export const noNote = (s: Pick<ItemState, 'key'>, id: number): HttpError => new HttpError(404, `${s.key} has no note ${id}; vantage_read ${s.key}#notes names each note's id`);

export async function targetOf(tx: Db, s: ItemState, id: number): Promise<Target> {
  const row = await maybe<{ position: string; actor_id: string | null; data: EventData; edited: string | null; files: NoteFile[] | null; retracted: boolean; newer: string | null }>(
    tx,
    `select e.position, e.actor_id, e.data, ${EDITED('e')} as edited, (select x.data -> 'files' from item_events x where x.item_id = e.item_id and x.type = 'note-edited' and (x.data ->> 'note')::bigint = e.position and x.data ? 'files' order by x.position desc limit 1) as files, not ${UNRETRACTED('e')} as retracted, ${NEWER('e')} as newer from item_events e where e.item_id = $1 and e.position = $2 and ${NOTE_EVENT('e')}`,
    [s.id, id],
  );
  if (!row) throw noNote(s, id);
  return { position: Number(row.position), actorId: row.actor_id, data: row.data, text: row.edited ?? noteText(row.data) ?? '', files: row.files ?? (row.data.type === 'noted' ? (row.data.files ?? []) : []), retracted: row.retracted, newer: row.newer === null ? null : Number(row.newer) };
}

/** Refuses a change to a note a newer one took the place of: the newer one is what the page says now. */
export function requireStands(s: ItemState, n: Target): void {
  if (n.newer !== null) throw new HttpError(409, `note ${n.newer} on ${s.key} took the place of note ${n.position}; change that one`);
}

/** Who asks to change a note. */
export type NoteChanger = Pick<Principal, 'userId' | 'teamIds' | 'system'>;

/** Whether the caller may change a note written by `author`: its author, the item's owner, its kind's workspace owner, or a Platform admin. */
export async function mayChangeNote(db: Db, p: NoteChanger, f: Pick<Found, 'item' | 'kind'>, author: { readonly actorId: string | null; readonly said?: string | null }): Promise<boolean> {
  if (overrides(p)) return true;
  if (author.actorId === p.userId || (author.said ?? null) === p.userId) return true;
  if (isOwner(f.item.owner, p)) return true;
  return (await workspaceById(db, f.kind.workspace_id))?.owner_user_id === p.userId;
}

export async function requireChange(ctx: AppContext, tx: Db, p: Principal, f: Found, t: Target, verb: 'edit' | 'retract' | 'replace'): Promise<void> {
  // A note a public reader is not shown is one they cannot name.
  if (f.publicly && !publicNotes(await publicLog(tx, f.item, readerOfPublic(f))).some((e) => e.position === t.position)) throw noNote(f.item, t.position);
  // A draft is the team's to send, so it is theirs to change and to throw away, whoever wrote it.
  if (verb !== 'replace' && !f.publicly && !f.app && f.caller.role === 'author' && !f.caller.stakes && byHand(p) && (await draftStands(tx, f.item, t))) return;
  const said = t.data.type === 'noted' ? (t.data.said?.by ?? null) : null;
  if (await mayChangeNote(tx, p, f, { actorId: t.actorId, said })) return;
  // An app acts as itself: it changes only the notes it wrote.
  if (t.actorId === actorOf(p).userId) return;
  throw forbidden(`only the note's author, ${f.item.key}'s owner, the owner of its kind's space, or a Platform admin may ${verb} note ${t.position}`);
}

/** An item whose notes the caller may change, as far as the item goes. */
export async function changeable(ctx: AppContext, p: Principal, ref: string): Promise<{ f: Found; named: (s: ItemState) => ReturnType<typeof namedBy> }> {
  const f = await findReadable(ctx, p, ref);
  requireNotManaged(f);
  requireNotStake(f);
  if (f.locked) throw forbidden(f.locked);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return { f, named: (x) => namedBy(f.kind.definition, x, members) };
}

/** The event that changes who a note on a request is for, or none when it is for them already. The asker's own words, and the note that answered them, stay public. */
async function audienceChange(tx: Db, f: Found, s: ItemState, n: Target, audience: Audience): Promise<Extract<AudienceEvent, { type: 'note-audience' }> | undefined> {
  if (n.data.type !== 'noted' && n.data.type !== 'moved') throw badRequest(`note ${n.position} on ${s.key} is a proof its team wrote, and stays with the team`);
  const last = await maybe<{ audience: Audience | null }>(tx, `select ${AUDIENCE_NOW('e')} as audience from item_events e where e.item_id = $1 and e.position = $2`, [s.id, n.position]);
  if ((last?.audience ?? n.data.audience ?? 'team') === audience) return undefined;
  if (audience === 'public' && n.data.type === 'noted' && (n.data.sent || n.data.outside)) throw badRequest(`note ${n.position} on ${s.key} is between the team and people outside the request, and its asker never reads it; write them a public note in your own words`);
  if (audience === 'public' && n.data.draft) throw notSent(s, n.position);
  if (audience === 'team' && n.data.audience === 'public' && (isAsker(s, n.actorId) || (n.data.type === 'moved' && answersAsker(f.kind.definition, n.data.from, n.data.to)))) throw badRequest(`note ${n.position} on ${s.key} stays public: it is an asker's own, or the answer they were given. Retract it to take it back`);
  return { type: 'note-audience', note: n.position, audience };
}

/** The files a note names once its words change, when that changes them: the ones it named beside its words, and the ones its new words embed. */
export async function filesAfter(ctx: AppContext, f: Found, n: Target, text: string): Promise<readonly NoteFile[] | undefined> {
  if (n.data.type !== 'noted') return undefined;
  const [was, now] = await Promise.all([embedsOf(ctx, f, n.text), embedsOf(ctx, f, text)]);
  const files = [...n.files.filter((x) => !was.some((w) => w.id === x.id)), ...now];
  return files.length === n.files.length && files.every((x) => n.files.some((y) => y.id === x.id)) ? undefined : files;
}

/** Changes a note's words, or on a request who it is for; the history keeps what it said before, and who made it public. */
export async function editNote(ctx: AppContext, p: Principal, ref: string, input: { readonly id: number; readonly text?: string | undefined; readonly audience?: Audience | undefined }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const t = input.text?.trim();
  if (t === undefined && !input.audience) throw badRequest('an edit of a note gives its new text, who it is for, or both');
  if (t === '') throw badRequest('an edited note has text; to take a note back, retract it');
  if (t !== undefined && t.length > NOTE_MAX) throw badRequest(tooLong('note', t.length, `a note is at most ${NOTE_MAX} characters; attach a longer text as a file`));
  const { f, named } = await changeable(ctx, p, ref);
  const names = t === undefined ? [] : await namedOthers(ctx.db, p, f.item.workspaceId, t);
  return commit({ ctx, p, key, ...(f.publicly ? { plain: true as const } : {}) }, f.item.id, async (tx, before) => {
    const s = before!;
    const n = await targetOf(tx, s, input.id);
    await requireChange(ctx, tx, p, f, n, 'edit');
    if (n.retracted) throw new HttpError(409, `note ${n.position} on ${s.key} is retracted; write a new note instead`);
    requireStands(s, n);
    const words = t !== undefined && t !== n.text;
    if (words && n.data.type === 'noted' && n.data.sent) throw new HttpError(409, `note ${n.position} on ${s.key} went out by mail, so its words stay as they were sent; answer it with what changed, and send that`);
    const who = input.audience ? await audienceChange(tx, f, s, n, input.audience) : undefined;
    if (!words && !who) return { events: [], line: `unchanged: note ${n.position} on ${s.key} already says that`, key: s.key, named };
    // Who it is for goes first where it turns to the team, and last where it turns public, so a feed between the two never shows the wrong words.
    const files = words ? await filesAfter(ctx, f, n, t) : undefined;
    const edit = words ? [{ id: s.id, data: { type: 'note-edited' as const, note: n.position, text: t, was: n.text, ...(names.length ? { names } : {}), ...(files ? { files } : {}) } }] : [];
    const turn = who ? [{ id: s.id, data: who }] : [];
    const said = [...(words ? [`edited note ${n.position} on ${s.key}; its history keeps what it said before`] : []), ...(who ? [`note ${n.position} on ${s.key} is ${who.audience === 'public' ? 'public now: whoever reads it in public reads this too' : 'for the team now'}`] : [])];
    return { events: who?.audience === 'team' ? [...turn, ...edit] : [...edit, ...turn], line: said.join('; '), key: s.key, named };
  });
}

/** Takes a note back: out of the notes, the item page, and every count; its history line stays. */
export async function retractNote(ctx: AppContext, p: Principal, ref: string, input: { readonly id: number; readonly reason?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const reason = input.reason?.trim();
  if (reason && reason.length > NOTE_MAX) throw badRequest(tooLong('reason', reason.length, `a reason is at most ${NOTE_MAX} characters`));
  const { f, named } = await changeable(ctx, p, ref);
  return commit({ ctx, p, key, ...(f.publicly ? { plain: true as const } : {}) }, f.item.id, async (tx, before) => {
    const s = before!;
    const n = await targetOf(tx, s, input.id);
    await requireChange(ctx, tx, p, f, n, 'retract');
    if (n.retracted) return { events: [], line: `unchanged: note ${n.position} on ${s.key} is already retracted`, key: s.key, named };
    requireStands(s, n);
    return { events: [{ id: s.id, data: { type: 'note-retracted', note: n.position, ...(reason ? { reason } : {}) } }], line: (await draftStands(tx, s, n)) ? `threw away draft ${n.position} on ${s.key}; nobody was sent it, and the history keeps its words` : `retracted note ${n.position} on ${s.key}; it leaves the notes and the counts, and its history line stays`, key: s.key, named };
  });
}

/** Whether a note is a reply that still waits for a Send. */
const draftStands = async (tx: Db, s: ItemState, n: Target): Promise<boolean> => 'draft' in n.data && (await maybe<{ now: string | null }>(tx, `select ${AUDIENCE_NOW('e')} as now from item_events e where e.item_id = $1 and e.position = $2`, [s.id, n.position]))?.now !== 'public';
