/**
 * The move verb (VAN-5001): an item goes to another state through the one
 * gate, with the values the move asks for in the same act (VAN-3175 point
 * 5): each saved just before the move, and what the move itself sets just
 * after it, or nothing at all when the gate refuses.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { findReadable, requireNotManaged, requireNotStake } from './access.ts';
import { landPictures } from './answer-pictures.ts';
import { approvalOf } from './approval-read.ts';
import { audienceOf } from './audience-rule.ts';
import { sending, sentWith } from './checkpoint-sent.ts';
import { refuseFenced } from './fence.ts';
import { pinOf } from './footing-read.ts';
import { withFreed } from './freed.ts';
import { attests, checkMove, membersOf, namedBy, openMoves, passes } from './gate.ts';
import { gradeOfMove } from './grade.ts';
import { groundOf } from './ground.ts';
import { classOf, rootOf } from './kinds.ts';
import { filled, fillEvents, readFill, requireFill } from './move-fields.ts';
import { setEvents } from './move-sets.ts';
import type { MoveInput } from './move-shape.ts';
import { meantState } from './move-word.ts';
import { checkedEvent } from './plan-refresh.ts';
import { refuseOpenClose } from './plans.ts';
import { acceptProposal } from './proposal-accept.ts';
import { blockIn, isProposal } from './proposal.ts';
import { isProofClose } from './proof-close.ts';
import { bodyOf } from './read.ts';
import { asks } from './questions.ts';
import { NOTE_MAX, type EventData } from './state.ts';
import { refuseMovedOn } from './seen.ts';
import { takeOn } from './take-on.ts';
import { actorOf, commit, repeat, type WriteAnswer } from './write.ts';

/** Moves an item to another state through the gate. A refusal names the moves open instead. */
export async function move(ctx: AppContext, p: Principal, ref: string, input: MoveInput, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findReadable(ctx, p, ref);
  requireNotManaged(f);
  if (input.note !== undefined && input.note.length > NOTE_MAX) throw badRequest(tooLong('note', input.note.length, `a note is at most ${NOTE_MAX} characters; attach a longer text as a file`));
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  requireNotStake(f, f.item.questions.some((q) => asks(q, p)) || openMoves(def, f.item, f.caller, members).length > 0);
  // A move named in the agent's own word (start, doing) is the one open move it fits.
  input = { ...input, to: meantState(def, f.item, f.caller, members, input.to) };
  // A proposal's move to a done state accepts it: its changes land with the move, in one act.
  if (isProposal(def) && (input.accept !== undefined || (input.to && classOf(def, input.to) === 'done'))) {
    if (input.labels || input.owner !== undefined || input.scope !== undefined) throw badRequest('accepting a proposal takes no labels, owner, or scope; its changes carry their own');
    if (input.on !== undefined) throw badRequest('accepting a proposal takes no day (on); only a report-done move says when the work was done');
    return acceptProposal(ctx, p, f, input, key);
  }
  if (input.accept !== undefined) throw badRequest(`${f.item.key} is not a proposal; accept answers a proposal`);
  const fill = await readFill(ctx, p, f, input);
  const ground = await groundOf(ctx, f.item);
  const sends = await sending(ctx, p, f, input.to);
  const read = isProposal(def) ? await checkedEvent(ctx, p, blockIn((await bodyOf(ctx, f.item)) ?? ''), f.item.id) : [];
  if (input.audience && !input.note?.trim()) throw badRequest('audience says who the note on the move is for; send it with a note');
  const moved = await commit({ ctx, p, key, ...(f.publicly ? { plain: true as const } : {}) }, f.item.id, async (tx, before) => {
    const s = before!;
    await refuseMovedOn(tx, p, actorOf(p), s, input.to);
    if (s.state === input.to) return { events: [], line: `unchanged: ${s.key} is already ${input.to}${fill ? '; the values sent with the move were not saved, so put them on the item' : ''}`, key: s.key, named: (x) => namedBy(def, x, members) };
    await refuseFenced(tx, p, s);
    const laid = filled(s, fill);
    // The approvals are read again as the item stands now, with what this move sets, so a type or words changed on the way skip nobody (VAN-3155 point 8).
    const gate = checkMove(def, s, input.to, f.caller, members, { ...input, ground: rootOf(def) === 'request' ? { ...ground, approval: await approvalOf(tx, def, laid) } : ground, filled: laid });
    if (!gate.ok) throw new HttpError(409, `${s.key} did not move: ${gate.why}`, { open: gate.open, say: gate.say });
    if (fill) requireFill(f, s, gate.move, fill);
    if (rootOf(def) === 'plan' && classOf(def, input.to) === 'done') await refuseOpenClose(tx, s);
    const given = fillEvents(s, fill);
    const sets = setEvents(filled(s, fill), gate.move, p.module || p.mirror || p.rule ? null : p.userId).what;
    const wrote = `${given.what.length ? `; saved ${given.what.join(', ')}` : ''}${sets.length && !f.publicly ? `; the move set ${sets.join(', ')}` : ''}`;
    const data: EventData = { type: 'moved', from: s.state, to: input.to, class: classOf(def, input.to)!, ...(input.note?.trim() ? { note: input.note.trim(), ...(audienceOf({ ...f, item: s }, p, input.audience, input.to) === 'public' ? { audience: 'public' as const } : {}) } : {}), ...(input.revision ? { revision: input.revision } : {}), ...(input.on !== undefined ? { on: input.on } : {}), ...(attests(def, gate.move) ? { submits: { userId: p.userId, agentId: p.agent?.id ?? null } } : {}), ...(classOf(def, input.to) === 'done' ? { grade: gradeOfMove(gate.move) } : {}), ...(gate.move.approval ? { pin: await pinOf(tx, p.orgId, s) } : {}), ...(isProofClose(gate.move) ? { onProof: gate.move.onProof } : {}), ...(ground.open.length && passes(def, gate.move) ? { open: ground.open } : {}) };
    const graded = data.type === 'moved' && data.grade ? `, done, ${data.grade}` : '';
    const takes = await takeOn(tx, p, def, s, input.to);
    const taken = takes.length ? `; ${takes[0]!.type === 'held' ? 'you hold it' : 'your run claims it'} while you work it` : '';
    const sent = await sentWith(tx, sends, s.id);
    const shown = await landPictures(tx, s.id, input.pictures ?? []);
    return { events: [...given.events.map((x) => ({ id: s.id, data: x })), { id: s.id, data, move: gate.move }, ...shown.map((x) => ({ id: s.id, data: x })), ...takes.map((x) => ({ id: s.id, data: x })), ...sent.events, ...(gate.move.label === 'decline' ? read : [])], line: `${s.key} moved ${s.state} → ${input.to} (${gate.move.label ?? 'move'})${input.on !== undefined ? `, done on ${input.on}, attested` : graded}${wrote}${taken}${sent.line}`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
  return f.publicly ? moved : withFreed(ctx, p, f.item.id, moved);
}
