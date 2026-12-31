/**
 * The two acts on a stale reference (VAN-3072), for a person on the Desk
 * and on the card: update the link, which sends the card's one edit to the
 * record through the same patch an agent sends (a wording fix, so the
 * record's Last updated stays) and ends the card; or keep it as is, which
 * dismisses it with a reason, so the same facts never raise it again. An
 * agent does the same with vantage_patch and vantage_item, as the card's
 * body says. A dark spot (VAN-0004) takes one act here too: a person names
 * who owns the thing, and the card ends once nothing else is missing.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, conflict } from '../http.ts';
import { findItem } from '../tracking/access.ts';
import { move } from '../tracking/write.ts';
import { placedByRef } from '../decisions/repo.ts';
import { patch } from '../text/change.ts';
import { staleRefs } from './facts.ts';
import { staleFinding, staleReference } from './detectors/stale-reference.ts';
import { dismissByHub, endByRecord, isInsight } from './insight.ts';
import { nameOwner } from '../estate/owner.ts';
import { DARK_SPOT, isDark, spotNamed } from '../estate/spots.ts';

/** What a person sends: update the link, or keep it with an optional reason. */
export type StaleAct = { readonly update: true } | { readonly keep: string };

/** The note a card kept as is carries when the person gave no reason. */
export const KEPT = 'Kept as is: the mention is history.';

export function parseStaleAct(body: unknown): StaleAct {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b['update'] === true) return { update: true };
  if (typeof b['keep'] === 'string') return { keep: b['keep'].slice(0, 4000) };
  throw badRequest('send { update: true } to update the link, or { keep: "why" } to keep it as is (the reason may be empty)');
}

/** Whether an item is an open stale-reference card. */
export const isStaleCard = (labels: Readonly<Record<string, unknown>>): boolean => labels['detector'] === staleReference.id;

/** Runs one act on an open stale-reference card as the person. Answers what it did, in a line. */
export async function settleStale(ctx: AppContext, p: Principal, key: string, act: StaleAct, idem: string | undefined): Promise<{ line: string }> {
  const f = await findItem(ctx, p, key);
  if (!isInsight(f.kind.definition) || !isStaleCard(f.item.labels)) throw badRequest(`${f.item.key} is not a stale-reference card; these acts end only one`);
  if (f.item.class !== 'not-started') throw conflict(`${f.item.key} has ended already (${f.item.state})`);
  if ('keep' in act) return { line: (await move(ctx, p, f.item.key, { to: 'dismissed', note: act.keep.trim() || KEPT }, idem)).line };
  const subject = String(f.item.labels['subject'] ?? '');
  const record = await placedByRef(ctx.db, p.orgId, subject.split(' ')[0] ?? '');
  if (!record) throw conflict(`${f.item.key} names no record that is still on the hub`);
  // The edit is worked out from what the record says now, never read back from the card.
  const now = (await staleRefs(ctx.db, p.orgId, record.id)).map(staleFinding).find((x) => x.subject === subject);
  if (now && !now.fix) throw conflict(`${subject} is a word of prose, rewritten by meaning: patch each sentence of ${subject.split(' ')[0]} with vantage_patch and the card ends by itself, or keep it with a reason`);
  if (now?.fix) await patch(ctx, p, [{ address: now.fix.address, old: now.fix.old, new: now.fix.new, ...(now.fix.all ? { all: true } : {}) }], { minor: true, message: `${now.fix.why} From ${f.item.key}.`, surface: p.surface });
  const ended = await endByRecord(ctx, p.orgId, f.item.id, subject);
  const cited = subject.split(' ')[0];
  return { line: `${now?.fix ? `${cited} updated` : `${cited} no longer says it`}; ${ended.join(', ') || f.item.key} ended` };
}

/** Whether an item is a dark spot's card. */
export const isSpotCard = (labels: Readonly<Record<string, unknown>>): boolean => labels['detector'] === DARK_SPOT;

/** Names who owns the thing an open dark-spot card is about; the card ends when that was all it lacked. */
export async function settleSpot(ctx: AppContext, p: Principal, key: string, owner: string): Promise<{ line: string }> {
  const f = await findItem(ctx, p, key);
  if (!isInsight(f.kind.definition) || !isSpotCard(f.item.labels)) throw badRequest(`${f.item.key} is not about a diagram or a repository that needs an owner`);
  if (f.item.class !== 'not-started') throw conflict(`${f.item.key} has ended already (${f.item.state})`);
  const spot = await spotNamed(ctx.db, p.orgId, String(f.item.labels['subject'] ?? ''));
  if (!spot) throw conflict(`${f.item.key} names nothing that is still on the hub`);
  const now = await nameOwner(ctx, p, spot, owner, p.surface);
  if (now && isDark(now.thing)) return { line: `${spot.thing.name} has an owner now; ${f.item.key} stays open for the rest` };
  await dismissByHub(ctx, p.orgId, f.item.id, 'It has an owner now, and nothing else was missing.', 'its owner was named');
  return { line: `${spot.thing.name} has an owner now; ${f.item.key} ended` };
}

/** Ends or answers one card, by what the person sent: an owner for a dark spot, else an act on a stale reference. */
export async function settle(ctx: AppContext, p: Principal, key: string, body: unknown, idem: string | undefined): Promise<{ line: string }> {
  const owner = ((body ?? {}) as Record<string, unknown>)['owner'];
  return typeof owner === 'string' && owner.trim() ? settleSpot(ctx, p, key, owner.trim().slice(0, 200)) : settleStale(ctx, p, key, parseStaleAct(body), idem);
}
