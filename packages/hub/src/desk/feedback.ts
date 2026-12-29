/**
 * A person says what is wrong with shipped work (VAN-3135 point 7), one
 * row for each problem. Each row becomes work an agent takes: one problem
 * reopens the item where its kind lets the person, with the row as the
 * move's note; several problems each become a new item that came from it,
 * as a split's parts do. The plan
 * says which, and whether a run starts, before the person sends. Shipped
 * work needs no press to accept: a person with nothing to say sends
 * nothing. Every write here is one of the item verbs (VAN-5001).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { withRequired } from '../tracking/labels.ts';
import { badRequest, forbidden } from '../http.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { classOf, stateOf } from '../tracking/kinds.ts';
import { membersOf, openMoves } from '../tracking/gate.ts';
import { isOwner } from '../tracking/owner.ts';
import { WRITTEN_TITLE_MAX } from '../tracking/state.ts';
import { attach, link, move, put, repeat } from '../tracking/write.ts';
import { shippedState } from './panel.ts';
import { itemHref } from '../web/item-href.ts';
import { workspaceSlug } from '../text/links.ts';
import { outcomeOf, partsOutcome } from './other-end.ts';
import { noteDeed, ownHand } from '../badges/did.ts';
import { PROBLEMS, wayOf, type FeedbackPlan, type FeedbackSent, type Problem } from './feedback-words.ts';

/** One problem as the person sent it. */
export interface FeedbackRow {
  readonly problem: Problem;
  readonly comment: string;
  readonly files: readonly File[];
}

/** The most problems one send carries, and the most files on one problem. */
export const ROWS_MAX = 20;
export const FILES_MAX = 10;

/** The shipped item, for its owner only: feedback is the owner's say on their own shipped work. */
async function shippedItem(ctx: AppContext, p: Principal, ref: string): Promise<Found> {
  const f = await findItem(ctx, p, ref);
  if (!isOwner(f.item.owner, f.caller)) throw forbidden(`only the owner of ${f.item.key} says what is wrong with it once it shipped`);
  if (!shippedState(f.kind.definition, f.item.state)) throw badRequest(`${f.item.key} has not shipped; while it is under way, a note on it reaches the work`);
  return f;
}

/** The move back into the work the reader may make from where the item stands: to an earlier state that is still open work. */
async function reopenMove(ctx: AppContext, f: Found): Promise<{ readonly to: string; readonly toText: string } | null> {
  const def = f.kind.definition;
  const at = def.states.findIndex((s) => s.id === f.item.state);
  const back = openMoves(def, f.item, f.caller, await membersOf(ctx.dbRead, f.item.orgId, def)).find((m) => def.states.findIndex((s) => s.id === m.to) < at && !['done', 'parked'].includes(classOf(def, m.to) ?? 'parked'));
  return back ? { to: back.to, toText: stateOf(def, back.to)?.text ?? back.to } : null;
}

/** What a send will do, read before it: the reopen move and its outcome, and what each new item causes. */
export async function feedbackPlan(ctx: AppContext, p: Principal, ref: string): Promise<FeedbackPlan> {
  const f = await shippedItem(ctx, p, ref);
  const back = await reopenMove(ctx, f);
  const reopen = back ? { ...back, line: (await outcomeOf(ctx, f, { type: 'moved', to: back.to }, 'note')).before } : null;
  return { key: f.item.key, title: f.item.title, href: itemHref(await workspaceSlug(ctx, f.item.workspaceId), f.item.key), reopen, parts: { line: await partsOutcome(ctx, f) } };
}

/** A row's words as a note or a body: the problem, then what the person wrote. */
function rowText(row: FeedbackRow): string {
  const said = row.comment.trim();
  return said ? `${PROBLEMS[row.problem]}. ${said}` : `${PROBLEMS[row.problem]}.`;
}

/** A new item's title: the problem and the first words of the comment, held to the written limit. */
function rowTitle(row: FeedbackRow): string {
  const first = row.comment.trim().split('\n')[0]?.trim() ?? '';
  const t = first ? `${PROBLEMS[row.problem]}: ${first}` : PROBLEMS[row.problem];
  return t.length <= WRITTEN_TITLE_MAX ? t : `${t.slice(0, WRITTEN_TITLE_MAX - 3).trimEnd()}...`;
}

async function attachAll(ctx: AppContext, p: Principal, key: string, files: readonly File[], idem: string): Promise<void> {
  for (const [i, file] of files.entries()) await attach(ctx, p, key, { name: file.name || `file-${i + 1}`, contentType: file.type || 'application/octet-stream', body: file.stream() }, `${idem}:f${i}`);
}

/** Sends the rows: each becomes work an agent takes. Sent twice with one key, it lands once. */
export async function sendFeedback(ctx: AppContext, p: Principal, ref: string, rows: readonly FeedbackRow[], idem: string): Promise<FeedbackSent> {
  if (!rows.length) throw badRequest('send at least one problem; shipped work with nothing wrong needs nothing sent');
  if (rows.length > ROWS_MAX) throw badRequest(`one send carries at most ${ROWS_MAX} problems`);
  if (rows.some((r) => r.files.length > FILES_MAX)) throw badRequest(`one problem carries at most ${FILES_MAX} files`);
  // A send that reopened the item already landed: the item is back in the work, so answer what it did.
  const again = await repeat(ctx, p, `${idem}:move`);
  if (again) {
    const f = await findItem(ctx, p, again.key);
    return { way: 'reopen', items: [{ key: f.item.key, href: itemHref(await workspaceSlug(ctx, f.item.workspaceId), f.item.key) }], line: `Already sent: ${f.item.key} went back into the work.` };
  }
  const f = await shippedItem(ctx, p, ref);
  const back = await reopenMove(ctx, f);
  const slug = await workspaceSlug(ctx, f.item.workspaceId);
  if (ownHand(p)) await noteDeed(ctx.db, p.userId, 'feedback', idem);
  if (back && wayOf(true, rows.length) === 'reopen') {
    const row = rows[0]!;
    await move(ctx, p, f.item.key, { to: back.to, note: rowText(row) }, `${idem}:move`);
    await attachAll(ctx, p, f.item.key, row.files, `${idem}:0`);
    return { way: 'reopen', items: [{ key: f.item.key, href: itemHref(slug, f.item.key) }], line: `${f.item.key} went back to ${back.toText}, with what you said.` };
  }
  const delegate = f.item.delegate?.agentId ?? true;
  const made: { key: string; href: string }[] = [];
  for (const [i, row] of rows.entries()) {
    const a = await put(ctx, p, { kind: f.kind.address, title: rowTitle(row), byHub: true, labels: withRequired(f.kind.definition, {}, 'bug'), body: `${rowText(row)}\n\nSaid about ${f.item.key} (${f.item.title}) after it shipped.`, owner: 'me', delegate }, `${idem}:p${i}`);
    await link(ctx, p, a.key, { rel: 'came-from', target: f.item.key }, `${idem}:l${i}`);
    await attachAll(ctx, p, a.key, row.files, `${idem}:${i}`);
    made.push({ key: a.key, href: itemHref(slug, a.key) });
  }
  return { way: 'parts', items: made, line: `${made.length === 1 ? 'A new item' : `${made.length} new items`} from ${f.item.key}: ${made.map((m) => m.key).join(', ')}.` };
}
