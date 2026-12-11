/**
 * Edit or retract a note on an item (VAN-3006). A note is never rewritten
 * in place: an edit is a `note-edited` event that names the note by its
 * event's position and keeps what it said before, and a retraction is a
 * `note-retracted` event that takes it out of the notes, the item page,
 * and every count. The history keeps both, with who made them. The note's
 * author, the item's owner, the owner of its kind's workspace, or a Platform
 * admin may change a note; anyone else is refused.
 */
import { overrides } from '../roles.ts';
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { findItem, requireNotManaged, type Found } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { isOwner } from './owner.ts';
import { NOTE_MAX, type EventData, type ItemState } from './state.ts';
import { EDITED, NOTE_EVENT, noteText, UNRETRACTED } from './note-sql.ts';
import { actorOf, commit, repeat, type WriteAnswer } from './write.ts';

interface Target {
  readonly position: number;
  readonly actorId: string | null;
  readonly data: EventData;
  readonly text: string;
  readonly retracted: boolean;
}

async function targetOf(tx: Db, s: ItemState, id: number): Promise<Target> {
  const row = await maybe<{ position: string; actor_id: string | null; data: EventData; edited: string | null; retracted: boolean }>(
    tx,
    `select e.position, e.actor_id, e.data, ${EDITED('e')} as edited, not ${UNRETRACTED('e')} as retracted from item_events e where e.item_id = $1 and e.position = $2 and ${NOTE_EVENT('e')}`,
    [s.id, id],
  );
  if (!row) throw new HttpError(404, `${s.key} has no note ${id}; vantage_read ${s.key}#notes names each note's id`);
  return { position: Number(row.position), actorId: row.actor_id, data: row.data, text: row.edited ?? noteText(row.data) ?? '', retracted: row.retracted };
}

/** Who asks to change a note. */
export type NoteChanger = Pick<Principal, 'userId' | 'teamIds' | 'system'>;

/** Whether the caller may change a note written by `author`: its author, the item's owner, its kind's workspace owner, or a Platform admin. */
export async function mayChangeNote(db: Db, p: NoteChanger, f: Pick<Found, 'item' | 'kind'>, author: { readonly actorId: string | null; readonly said?: string | null }): Promise<boolean> {
  if (overrides(p)) return true;
  if (author.actorId === p.userId || (author.said ?? null) === p.userId) return true;
  if (isOwner(f.item.owner, p)) return true;
  const ws = await maybe<{ owner: string | null }>(db, 'select owner_user_id as owner from workspaces where id = $1', [f.kind.workspace_id]);
  return ws?.owner === p.userId;
}

async function requireChange(tx: Db, p: Principal, f: Found, t: Target, verb: 'edit' | 'retract'): Promise<void> {
  const said = t.data.type === 'noted' ? (t.data.said?.by ?? null) : null;
  if (await mayChangeNote(tx, p, f, { actorId: t.actorId, said })) return;
  // An app acts as itself: it changes only the notes it wrote.
  if (t.actorId === actorOf(p).userId) return;
  throw forbidden(`only the note's author, ${f.item.key}'s owner, the owner of its kind's workspace, or a Platform admin may ${verb} note ${t.position}`);
}

async function found(ctx: AppContext, p: Principal, ref: string): Promise<{ f: Found; named: (s: ItemState) => ReturnType<typeof namedBy> }> {
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  if (f.locked) throw forbidden(f.locked);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return { f, named: (x) => namedBy(f.kind.definition, x, members) };
}

/** Changes a note's words; the history keeps what it said before. */
export async function editNote(ctx: AppContext, p: Principal, ref: string, input: { readonly id: number; readonly text: string }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const t = input.text.trim();
  if (!t) throw badRequest('an edited note has text; to take a note back, retract it');
  if (t.length > NOTE_MAX) throw badRequest(tooLong('note', t.length, `a note is at most ${NOTE_MAX} characters; attach a longer text as a file`));
  const { f, named } = await found(ctx, p, ref);
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const n = await targetOf(tx, s, input.id);
    await requireChange(tx, p, f, n, 'edit');
    if (n.retracted) throw new HttpError(409, `note ${n.position} on ${s.key} is retracted; write a new note instead`);
    if (n.text === t) return { events: [], line: `unchanged: note ${n.position} on ${s.key} already says that`, key: s.key, named };
    return { events: [{ id: s.id, data: { type: 'note-edited', note: n.position, text: t, was: n.text } }], line: `edited note ${n.position} on ${s.key}; its history keeps what it said before`, key: s.key, named };
  });
}

/** Takes a note back: out of the notes, the item page, and every count; its history line stays. */
export async function retractNote(ctx: AppContext, p: Principal, ref: string, input: { readonly id: number; readonly reason?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const reason = input.reason?.trim();
  if (reason && reason.length > NOTE_MAX) throw badRequest(tooLong('reason', reason.length, `a reason is at most ${NOTE_MAX} characters`));
  const { f, named } = await found(ctx, p, ref);
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const n = await targetOf(tx, s, input.id);
    await requireChange(tx, p, f, n, 'retract');
    if (n.retracted) return { events: [], line: `unchanged: note ${n.position} on ${s.key} is already retracted`, key: s.key, named };
    return { events: [{ id: s.id, data: { type: 'note-retracted', note: n.position, ...(reason ? { reason } : {}) } }], line: `retracted note ${n.position} on ${s.key}; it leaves the notes and the counts, and its history line stays`, key: s.key, named };
  });
}
