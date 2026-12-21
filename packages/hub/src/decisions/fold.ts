/**
 * Folding one record into another (VAN-3087): a decision that changed by
 * less than a 180 is one record, so a record written to amend, restate, or
 * partly replace another folds into the one that stays. The record that
 * stays keeps its number and id. The folded record's numbers become
 * aliases of it, so no number is handed out again and an old citation
 * still resolves. Every document and record that cites the folded record
 * is rewritten to cite the one that stays, and each item that rests on it
 * is linked to the one that stays. Its revisions, comments, and governed
 * boxes join the one that stays, and so do the words its people said. The words the one that stays says are
 * the caller's to write, with a patch before or after the fold: the fold
 * moves no prose of its own, but one. A successor that should have been an
 * edit folds into the record it superseded, which takes the successor's
 * body and status as the decision in force, under its own number and
 * first decision day.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { audit } from '../audit.ts';
import { badRequest, HttpError } from '../http.ts';
import { queueDetectors } from '../insights/queue.ts';
import { queueStalePass } from '../jobs/stale-queue.ts';
import { link } from '../tracking/link-write.ts';
import { mustRule } from './authority.ts';
import { citingSources, rewriteSource, type MovePlace } from './move.ts';
import { aliasesOf, lockRegistry, placedById, refOf, updateDecisionRow, type PlacedRow } from './repo.ts';
import { recordUrl, requireDecision } from './read.ts';
import { rewriteRecordText, type Move } from './rewrite.ts';
import { fieldsOf, remember, whoOf } from './write.ts';
import { wordsFor } from './said-words.ts';
import { qualifiedRef } from '@vantage/model';

export const FoldSchema = z
  .object({
    into: z.string().trim().min(1).describe('The record that stays: SHOP-2001'),
    dryRun: z.boolean().optional(),
    message: z.string().max(500).optional(),
  })
  .strict();
export type FoldInput = z.input<typeof FoldSchema>;

export interface FoldReport {
  readonly dryRun: boolean;
  readonly from: string;
  readonly into: string;
  readonly url: string;
  /** The citations that now resolve to the record that stays. */
  readonly aliases: readonly string[];
  readonly rewritten: readonly MovePlace[];
  readonly cannot: readonly MovePlace[];
  readonly hidden: number;
  /** Items that rested on the folded record, by key, now linked to the one that stays. */
  readonly items: readonly string[];
  /** Items whose link could not be moved, each with why. */
  readonly itemsCannot: readonly { key: string; reason: string }[];
  /** The one that stays was superseded by the folded record, and took its body and status. */
  readonly takes: boolean;
}

const swap = (ids: readonly string[], from: string, to: string, self: string): string[] => [...new Set(ids.map((x) => (x === from ? to : x)))].filter((x) => x !== self);

export async function foldDecision(ctx: AppContext, p: Principal, ref: string, input: FoldInput): Promise<FoldReport> {
  const parsed = FoldSchema.safeParse(input);
  if (!parsed.success) throw badRequest('invalid fold', { issues: parsed.error.issues.map((i) => `${i.path.join('.') || 'fold'}: ${i.message}`) });
  const v = parsed.data;
  const { row: gone } = await requireDecision(ctx, p, ref, 'author');
  const { row: stays, workspace } = await requireDecision(ctx, p, v.into, 'author');
  if (gone.id === stays.id) throw badRequest(`${refOf(gone)} cannot fold into itself`);
  // A successor folds back into the record it superseded, which takes its place.
  const takes = stays.superseded_by_id === gone.id;
  if (!takes && !['accepted', 'proposed'].includes(stays.status)) throw badRequest(`${refOf(stays)} is ${stays.status}; fold into a record in force, or fold its successor into it`);
  for (const r of [gone, stays]) if (r.revision || r.promotion) throw new HttpError(409, `${refOf(r)} has a ${r.revision ? 'revision' : 'move'} waiting on its rulers; it folds once that is ruled`);
  // Folding ends one record and changes what the other holds: both are the caller's to rule.
  await mustRule(ctx.db, p, gone, refOf(gone), 'retire', 'write');
  await mustRule(ctx.db, p, stays, refOf(stays), 'amend', 'write');
  const m: Move = { fromRegistry: gone.registry_id, fromPrefix: gone.prefix, fromNumber: gone.number, toRegistry: stays.registry_id, toPrefix: stays.prefix, toNumber: stays.number };
  const planned = await citingSources(ctx, p, gone);
  const records = planned.records.filter((x) => x.row.id !== stays.id);
  const aliases = [refOf(gone), ...(await aliasesOf(ctx.db, [gone.id])).map((a) => qualifiedRef(a.prefix, a.number))];
  const items = await ctx.db.query<{ key: string }>("select distinct i.key from item_links l join items i on i.id = l.item_id where l.rel = 'decision' and l.target = $1 order by i.key", [gone.id]);
  const from = refOf(gone);
  const into = refOf(stays);
  const base = { dryRun: v.dryRun ?? false, from, into, url: recordUrl(workspace, into), aliases, hidden: planned.hidden, takes };
  if (base.dryRun) return { ...base, rewritten: [...planned.docs, ...records].map((x) => x.place), cannot: planned.cannot, items: items.map((i) => i.key), itemsCannot: [] };
  const message = v.message ?? `${from} folded into ${into}`;
  // The one that stays holds what its people said for both records (VAN-0017), each line reworded as before (VAN-0030).
  const said = [...new Set([...stays.said, ...gone.said])];
  const body = takes ? gone : stays;
  const words = await wordsFor(ctx, { said: [...stays.said, ...gone.said], words: [...stays.words, ...gone.words] }, said, { title: body.title, decision: body.decision });

  // Items move first, by their own events (VAN-3006): an item that links both for a moment loses nothing.
  const moved: string[] = [];
  const itemsCannot: { key: string; reason: string }[] = [];
  for (const { key } of items) {
    try {
      await link(ctx, p, key, { rel: 'decision', target: into }, undefined);
      await link(ctx, p, key, { rel: 'decision', target: gone.id, remove: true }, undefined);
      moved.push(key);
    } catch (err) {
      itemsCannot.push({ key, reason: (err as Error).message });
    }
  }

  const rewrote: MovePlace[] = [];
  await ctx.db.transaction(async (tx) => {
    for (const id of [...new Set([gone.registry_id, stays.registry_id])].sort()) await lockRegistry(tx, id);
    for (const { row, place } of records) {
      const fresh = (await placedById(tx, p.orgId, row.id))!;
      if (await citingNext(ctx, tx, p, fresh, gone, stays, m)) rewrote.push(place);
    }
    // The one that stays no longer names the record it took in.
    const self = (await placedById(tx, p.orgId, stays.id))!;
    if (takes) {
      // The decision in force is the successor's: the record keeps its number, its first day, and its own predecessor.
      const next = (await placedById(tx, p.orgId, gone.id))!;
      const related = swap([...self.related, ...next.related], gone.id, stays.id, stays.id);
      await updateDecisionRow(tx, stays.id, { ...fieldsOf(next), said, words, decided_on: self.decided_on, related, amends: swap(next.amends, gone.id, stays.id, stays.id), supersedes_id: self.supersedes_id, superseded_by_id: next.superseded_by_id }, false);
    } else {
      await updateDecisionRow(tx, stays.id, { ...fieldsOf(self), said, words, related: swap(self.related, gone.id, stays.id, stays.id), amends: swap(self.amends, gone.id, stays.id, stays.id), supersedes_id: self.supersedes_id === gone.id ? null : self.supersedes_id, superseded_by_id: self.superseded_by_id === gone.id ? null : self.superseded_by_id }, true);
    }
    await takeOver(tx, p.orgId, gone, stays);
    await remember(ctx, tx, p, stays.id, `${message}: ${from} (${gone.title}) is now this record, and ${aliases.join(', ')} ${aliases.length === 1 ? 'resolves' : 'resolve'} here`, 'decision.fold', { folded: { id: gone.id, ref: from, title: gone.title, status: gone.status, decision: gone.decision, said: gone.said } });
  });
  const cannot = [...planned.cannot];
  for (const { id, place } of planned.docs) {
    try {
      const why = await rewriteSource(ctx, p, id, [m], [], message);
      if (why) cannot.push({ ...place, reason: why });
      else rewrote.push(place);
    } catch (err) {
      cannot.push({ ...place, reason: (err as Error).message });
    }
  }
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'decision.fold', surface: p.surface, target: `decision:${stays.id}`, details: { from, into, aliases, rewritten: rewrote.map((x) => x.source), cannot: cannot.map((x) => x.source), items: moved } });
  ctx.log.info('decision.fold', { from, into, rewritten: rewrote.length, cannot: cannot.length, items: moved.length });
  await queueDetectors(ctx, p.orgId);
  await queueStalePass(ctx.db, p.orgId);
  return { ...base, rewritten: rewrote, cannot, items: moved, itemsCannot };
}

/** One record that cited the folded one now cites the one that stays, in its prose and its links; true when it changed. */
async function citingNext(ctx: AppContext, tx: Db, p: Principal, row: PlacedRow, gone: PlacedRow, stays: PlacedRow, m: Move): Promise<boolean> {
  const w = { registry: row.registry_id, self: false };
  const r = (t: string): string => rewriteRecordText(t, m, w);
  const was = fieldsOf(row);
  const next = {
    ...was,
    title: r(row.title),
    context: r(row.context),
    decision: r(row.decision),
    design: r(row.design),
    consequences: r(row.consequences),
    alternatives: row.alternatives.map((a) => ({ option: r(a.option), rejected: r(a.rejected) })),
    related: swap(row.related, gone.id, stays.id, row.id),
    amends: swap(row.amends, gone.id, stays.id, row.id),
    supersedes_id: row.supersedes_id === gone.id ? (stays.id === row.id ? null : stays.id) : row.supersedes_id,
    superseded_by_id: row.superseded_by_id === gone.id ? (stays.id === row.id ? null : stays.id) : row.superseded_by_id,
  };
  if (JSON.stringify(was) === JSON.stringify(next)) return false;
  // A rewritten citation is wording: what the record decides is the same.
  await updateDecisionRow(tx, row.id, next, true);
  await remember(ctx, tx, p, row.id, `cites ${refOf(stays)}, which ${refOf(gone)} folded into`, 'decision.update');
  return true;
}

/** The one that stays takes over everything that hung on the folded record, and the folded record goes; its numbers become aliases of the one that stays. */
async function takeOver(tx: Db, orgId: string, gone: PlacedRow, stays: PlacedRow): Promise<void> {
  await tx.query('insert into decision_links (decision_id, org_id, document_id, target_kind, target_id) select $2, org_id, document_id, target_kind, target_id from decision_links where decision_id = $1 on conflict do nothing', [gone.id, stays.id]);
  await tx.query('update decision_revisions set decision_id = $2 where decision_id = $1', [gone.id, stays.id]);
  await tx.query('update comments set decision_id = $2 where decision_id = $1', [gone.id, stays.id]);
  await tx.query('update comment_mentions set decision_id = $2 where decision_id = $1', [gone.id, stays.id]);
  await tx.query("update things set home_id = $2 where home_id = $1 and kind = 'comment'", [gone.id, stays.id]);
  await tx.query('insert into spine_seams (org_id, workspace_id, n, name, decision_id) select org_id, workspace_id, n, name, $2 from spine_seams where decision_id = $1 on conflict do nothing', [gone.id, stays.id]);
  await tx.query("update links set target_id = $2 where target_id = $1 and source_id <> $2", [gone.id, stays.id]);
  // A record the folded one superseded, or was superseded by, links to the one that stays.
  await tx.query('update decisions set supersedes_id = $2 where supersedes_id = $1 and id <> $2', [gone.id, stays.id]);
  await tx.query('update decisions set superseded_by_id = $2 where superseded_by_id = $1 and id <> $2', [gone.id, stays.id]);
  await tx.query("update thing_aliases set thing_id = $2 where thing_id = $1", [gone.id, stays.id]);
  await tx.query("insert into thing_aliases (org_id, kind, home_id, name, thing_id) values ($1, 'record', $2, $3, $4) on conflict (org_id, kind, home_id, name) do update set thing_id = excluded.thing_id", [orgId, gone.registry_id, String(gone.number), stays.id]);
  // Its numbers are aliases of the one that stays now; the delete keeps them.
  await tx.query('delete from decisions where id = $1', [gone.id]);
}

/** What the fold tool answers an agent. */
export function foldText(r: FoldReport, publicUrl: string): string {
  const out = [`${r.dryRun ? 'Would fold' : 'Folded'} ${r.from} into ${r.into} (${publicUrl}${r.url}). ${r.aliases.join(', ')} ${r.dryRun ? 'would resolve' : 'resolves'} to ${r.into}, and no other record takes ${r.aliases.length === 1 ? 'the number' : 'those numbers'}.`];
  const line = (x: MovePlace): string => `- ${x.kind} ${x.source} (${x.title}): ${x.places.join(', ')}${x.reason ? `. ${x.reason}` : ''}`;
  out.push('', r.dryRun ? 'Would rewrite:' : 'Rewrote:', ...(r.rewritten.length ? r.rewritten.map(line) : ['- nothing']));
  if (r.cannot.length) out.push('', 'Cannot rewrite (the alias keeps them resolving):', ...r.cannot.map(line));
  if (r.hidden) out.push('', `${r.hidden} more cite it in places you cannot open; the alias keeps them resolving.`);
  if (r.items.length) out.push('', `${r.dryRun ? 'Would link' : 'Linked'} to ${r.into}: ${r.items.join(', ')}. An approved one that pinned ${r.from} reads stale until its owner looks again.`);
  if (r.itemsCannot.length) out.push('', 'Could not move:', ...r.itemsCannot.map((x) => `- ${x.key}: ${x.reason}`));
  if (r.takes) out.push('', `${r.into} ${r.dryRun ? 'would take' : 'took'} ${r.from}'s body and status: it is the decision in force, under its own number.`);
  if (!r.dryRun) out.push('', `Write what ${r.into} says now with vantage_patch${r.takes ? `, so it reads as one decision with no story of ${r.from}` : ', if you have not: the fold moves no prose'}.`);
  return out.join('\n');
}
