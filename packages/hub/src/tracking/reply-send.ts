/**
 * Send: a person's press that brings a draft reply to whoever asked
 * (VAN-3163 point 4). One event makes the note public, which mails it, and
 * says whether the words went out as an agent wrote them. The press carries
 * the words its person read, so nothing that changed since goes out unread.
 * No agent, run, key, or app has this door, whatever it was handed.
 */
import { tooLong } from '@vantage/model/too-long';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { HttpError, badRequest } from '../http.ts';
import { replied, type Then } from '../service-desk/reply.ts';
import { requireAuthor } from './access.ts';
import { changeable, filesAfter, noNote, requireStands, targetOf } from './note-fix.ts';
import { namedOthers } from './note-names.ts';
import { AUDIENCE_NOW, noteText } from './note-sql.ts';
import { byHand, notSent } from './reply-hold.ts';
import { replyApproval, replyWaits } from './reply-approvals.ts';
import { NOTE_MAX, type EventData, type ItemState } from './state.ts';
import { commit, repeat, type Pending, type WriteAnswer } from './write.ts';

export interface SendInput {
  readonly id: number;
  /** The words as their sender read them: the draft's own, or what they made of it. */
  readonly text: string;
  /** On a service desk's ticket: what the desk does next, and by when. */
  readonly then?: Then | undefined;
}

/** The last words an agent gave a note, or the first it was written with when no agent wrote it. */
async function agentsWords(tx: Db, s: ItemState, note: number): Promise<string> {
  const rows = await tx.query<{ data: EventData; agent_id: string | null }>("select data, agent_id from item_events where item_id = $1 and (position = $2 or (type = 'note-edited' and (data ->> 'note')::bigint = $2)) order by position", [s.id, note]);
  const last = rows.findLast((r) => r.agent_id !== null) ?? rows[0]!;
  return (last.data.type === 'note-edited' ? last.data.text : noteText(last.data)) ?? '';
}

/** Sends a draft to whoever asked, as its person read it. Words an approver has to read first are kept, and wait for their yes. */
export async function sendDraft(ctx: AppContext, p: Principal, ref: string, input: SendInput, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const text = input.text.trim();
  if (!text) throw badRequest('a reply has text; to drop the draft, throw it away');
  if (text.length > NOTE_MAX) throw badRequest(tooLong('note', text.length, `a note is at most ${NOTE_MAX} characters; attach a longer text as a file`));
  const { f, named } = await changeable(ctx, p, ref);
  if (f.publicly) throw noNote(f.item, input.id);
  requireAuthor(f);
  if (!byHand(p)) throw notSent(f.item, input.id);
  const names = await namedOthers(ctx.db, p, f.item.workspaceId, text);
  const beside = await replied(ctx, p, f, { then: input.then, toAsker: true });
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const n = await targetOf(tx, s, input.id);
    const draft = (n.data.type === 'noted' || n.data.type === 'moved') && n.data.draft;
    if (!draft) throw badRequest(`note ${n.position} on ${s.key} is no draft; write a public note to answer`);
    if (n.retracted) throw new HttpError(409, `the draft on ${s.key} was thrown away; write a new one`, { say: 'This draft was thrown away already, so nothing was sent.', moved: true });
    requireStands(s, n);
    if ((await maybe<{ now: string | null }>(tx, `select ${AUDIENCE_NOW('e')} as now from item_events e where e.item_id = $1 and e.position = $2`, [s.id, n.position]))?.now === 'public') throw new HttpError(409, `note ${n.position} on ${s.key} was sent already`, { say: 'This reply was sent already.', moved: true });
    const changed = text !== n.text;
    const files = changed ? await filesAfter(ctx, f, n, text) : undefined;
    const edit: Pending[] = changed ? [{ id: s.id, data: { type: 'note-edited', note: n.position, text, was: n.text, ...(names.length ? { names } : {}), ...(files ? { files } : {}) } }] : [];
    const waits = replyWaits(await replyApproval(tx, f.kind.definition, s, { note: n.position, text, files: files ?? n.files }));
    if (waits && !changed) throw new HttpError(409, `the draft on ${s.key} is not sent: ${waits}`, { say: `This reply was not sent. ${waits}` });
    if (waits) return { events: edit, line: `kept your words on the draft on ${s.key}, and sent nothing yet: ${waits}`, key: s.key, named };
    const helped = n.data.type === 'noted' && !!n.data.answer;
    const sent = text === (await agentsWords(tx, s, n.position)) ? 'as-written' : 'changed';
    const after = beside(s);
    await after.keep?.(tx);
    return { events: [...edit, { id: s.id, data: { type: 'note-audience', note: n.position, audience: 'public', sent, ...(helped ? { helped: true as const } : {}) } }, ...after.events], line: `sent note ${n.position} on ${s.key} to whoever asked${after.said}`, key: s.key, named };
  });
}
