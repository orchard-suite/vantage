/**
 * Threads on an item (VAN-3006, VAN-5017). A thread begins with a note or a
 * question, and every answer names that beginning, so an answer to an
 * answer joins the same one. Whoever may write a note may settle a thread,
 * by saying in one line what came of it, and open it again. A note that a
 * later one took the place of is part of no thread: the later one is.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest } from '../http.ts';
import { findReadable, requireAuthorOrAsker, type Found } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { noNote, requireChange, targetOf } from './note-fix.ts';
import { OUTCOME_MAX } from './note-events.ts';
import { NEWER, NOTE_EVENT, UNRETRACTED } from './note-sql.ts';
import { publicLog } from './public-log.ts';
import { publicNotes, readerOfPublic } from './public-view.ts';
import type { EventData, ItemState } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

interface Row {
  readonly position: string;
  readonly data: EventData;
  readonly retracted: boolean;
}

/** The newer note that stands in place of note `id`, through each that took another's place, or none. */
export async function standsFor(tx: Db, itemId: string, id: number): Promise<number | undefined> {
  const row = await maybe<{ newer: string | null }>(tx, `select ${NEWER('e')} as newer from item_events e where e.item_id = $1 and e.position = $2`, [itemId, id]);
  return row?.newer ? ((await standsFor(tx, itemId, Number(row.newer))) ?? Number(row.newer)) : undefined;
}

async function rowOf(tx: Db, f: Found, s: ItemState, id: number): Promise<Row> {
  const row = await maybe<Row>(tx, `select e.position, e.data, not ${UNRETRACTED('e')} as retracted from item_events e where e.item_id = $1 and e.position = $2 and (${NOTE_EVENT('e')} or e.type in ('asked', 'ran'))`, [s.id, id]);
  if (!row) throw noNote(s, id);
  if (f.publicly) {
    const log = await publicLog(tx, f.item, readerOfPublic(f));
    if (![...publicNotes(log), ...log.events.filter((e) => e.data.type === 'asked')].some((e) => e.position === id)) throw noNote(s, id);
  }
  return row;
}

/** The thread a note or a question is in, by the event that began it. */
export async function threadOf(tx: Db, f: Found, s: ItemState, id: number, answers = false): Promise<{ readonly root: number; readonly data: EventData }> {
  const newest = (await standsFor(tx, s.id, id)) ?? id;
  const row = await rowOf(tx, f, s, newest);
  // A thread whose first note was taken back goes on by its answers.
  if (row.retracted && !answers) throw new HttpError(409, `note ${id} on ${s.key} was taken back; write a new note instead`);
  if (row.data.type === 'noted' && row.data.re !== undefined) return threadOf(tx, f, s, row.data.re, true);
  return { root: newest, data: row.data };
}

/** The note a new one takes the place of: one the caller may change, that stands. */
export async function replaceable(ctx: AppContext, tx: Db, p: Principal, f: Found, s: ItemState, id: number): Promise<number> {
  const newest = (await standsFor(tx, s.id, id)) ?? id;
  const n = await targetOf(tx, s, newest);
  await requireChange(ctx, tx, p, f, n, 'replace');
  if (n.retracted) throw new HttpError(409, `note ${id} on ${s.key} was taken back; write a new note instead`);
  if (n.data.type !== 'noted') throw badRequest(`note ${id} on ${s.key} came with a move or a measure and stays with it; answer it with replyTo, or write a new note`);
  if (n.data.sent) throw new HttpError(409, `note ${newest} on ${s.key} went out by mail, so nothing takes its place; answer it with what changed, and send that`);
  return newest;
}

/** Whether a thread is settled now, and as what: its newest settling, unless it was opened again since. */
async function settledAs(tx: Db, itemId: string, root: number): Promise<string | undefined> {
  const last = await maybe<{ data: EventData }>(tx, "select data from item_events where item_id = $1 and type in ('note-settled', 'note-reopened') and (data ->> 'note')::bigint = $2 order by position desc limit 1", [itemId, root]);
  return last?.data.type === 'note-settled' ? last.data.outcome : undefined;
}

async function thread(ctx: AppContext, p: Principal, ref: string, id: number, key: string | undefined, act: (tx: Db, s: ItemState, t: { readonly root: number; readonly data: EventData }) => Promise<{ readonly event?: EventData; readonly line: string }>): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findReadable(ctx, p, ref);
  requireAuthorOrAsker(f);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key, ...(f.publicly ? { plain: true as const } : {}) }, f.item.id, async (tx, before) => {
    const s = before!;
    const done = await act(tx, s, await threadOf(tx, f, s, id));
    return { events: done.event ? [{ id: s.id, data: done.event }] : [], line: done.line, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
}

/** Settles a thread: what came of it, in one line that stays on the page. */
export async function settleNote(ctx: AppContext, p: Principal, ref: string, input: { readonly id: number; readonly outcome: string }, key: string | undefined): Promise<WriteAnswer> {
  const outcome = input.outcome.replace(/\s+/g, ' ').trim();
  if (!outcome) throw badRequest('`outcome` says what came of it, in one line: what was decided or done');
  if (outcome.length > OUTCOME_MAX) throw badRequest(`\`outcome\` is one line of at most ${OUTCOME_MAX} characters, and this has ${outcome.length}; answer the note with the rest`);
  return thread(ctx, p, ref, input.id, key, async (tx, s, { root, data }) => {
    if (data.type === 'asked' && s.questions.some((q) => q.id === data.id)) throw new HttpError(409, `the question at ${root} on ${s.key} is open; its answer settles it`);
    if ((await settledAs(tx, s.id, root)) === outcome) return { line: `unchanged: note ${root} on ${s.key} is settled with those words` };
    return { event: { type: 'note-settled', note: root, outcome }, line: `settled note ${root} on ${s.key}: ${outcome}` };
  });
}

/** Opens a settled thread again. */
export async function reopenNote(ctx: AppContext, p: Principal, ref: string, input: { readonly id: number }, key: string | undefined): Promise<WriteAnswer> {
  return thread(ctx, p, ref, input.id, key, async (tx, s, { root, data }) => {
    const answered = data.type === 'asked' && !s.questions.some((q) => q.id === data.id);
    const last = await maybe<{ type: string }>(tx, "select type from item_events where item_id = $1 and type in ('note-settled', 'note-reopened') and (data ->> 'note')::bigint = $2 order by position desc limit 1", [s.id, root]);
    if (last ? last.type === 'note-reopened' : !answered) return { line: `unchanged: note ${root} on ${s.key} is not settled` };
    return { event: { type: 'note-reopened', note: root }, line: `opened note ${root} on ${s.key} again` };
  });
}
