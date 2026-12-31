/**
 * A wording fix the hub makes itself (VAN-3195): a record that cites a
 * record a later one superseded, lists one no longer in force as related,
 * or uses a retired name with one exact replacement. It is a minor write,
 * so the record's Last updated stays, and its revision is the hub's, with
 * the edit that puts the old words back. What a person said (`said`) is
 * never rewritten.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { qualifiedRef } from '@vantage/model';
import { audit } from '../audit.ts';
import { indexRecord } from './citations.ts';
import { present, type Reach } from './read.ts';
import { addRevision, placedById, placedByRef, reindex, updateDecisionRow, type DecisionFields, type RegistryRow } from './repo.ts';
import { followRecord } from '../page-comments/places.ts';
import { fieldsOf } from './write.ts';

/** The fix as the stale finding states it: what the record says, and what it says instead; no replacement drops a related record. */
export interface Rewording {
  readonly recordId: string;
  readonly cited: string;
  readonly use?: string | undefined;
  /** related: the citation sits in its related list; otherwise in its prose. */
  readonly related: boolean;
}

const swap = (text: string, from: string, to: string): string => text.split(from).join(to);

/** The record's fields with the fix made, or undefined when it says nothing the fix changes. */
async function reworded(ctx: AppContext, orgId: string, f: DecisionFields, w: Rewording): Promise<DecisionFields | undefined> {
  if (w.related) {
    const cited = await placedByRef(ctx.db, orgId, w.cited);
    if (!cited || !f.related.includes(cited.id)) return undefined;
    const use = w.use ? await placedByRef(ctx.db, orgId, w.use) : undefined;
    if (w.use && !use) return undefined;
    const related = f.related.flatMap((id) => (id !== cited.id ? [id] : use && !f.related.includes(use.id) ? [use.id] : []));
    return { ...f, related };
  }
  if (!w.use) return undefined;
  const r = (t: string): string => swap(t, w.cited, w.use!);
  const next: DecisionFields = { ...f, title: r(f.title), context: r(f.context), decision: r(f.decision), design: r(f.design), consequences: r(f.consequences), alternatives: f.alternatives.map((a) => ({ option: r(a.option), rejected: r(a.rejected) })) };
  return JSON.stringify(next) === JSON.stringify(f) ? undefined : next;
}

/** The whole organization, as a revision's snapshot reads it. */
async function wholeReach(ctx: AppContext, orgId: string): Promise<Reach> {
  const ws = await ctx.db.query<{ id: string; slug: string }>('select id, slug from workspaces where org_id = $1', [orgId]);
  const registries = await ctx.db.query<RegistryRow>('select * from decision_registries where org_id = $1', [orgId]);
  return { slugs: new Map(ws.map((w) => [w.id, w.slug])), registries };
}

/** Writes a record as the hub, as a wording fix: a minor write whose revision and audit line carry `line`. */
export async function hubWrite(ctx: AppContext, orgId: string, row: { readonly id: string; readonly prefix: string; readonly number: number }, next: DecisionFields, line: string): Promise<void> {
  const ref = qualifiedRef(row.prefix, row.number);
  const hub: Principal = { userId: '', orgId, subject: 'Vantage', teamIds: [], surface: 'system', via: 'none' };
  await ctx.db.transaction(async (tx) => {
    await updateDecisionRow(tx, row.id, next, true);
    await reindex(tx, row.id);
    await indexRecord(tx, orgId, row.id);
    await followRecord(tx, ctx.log, row.id);
    const fresh = (await placedById(tx, orgId, row.id))!;
    const snapshot = (await present({ ...ctx, db: tx }, hub, [fresh], await wholeReach({ ...ctx, db: tx }, orgId), true))[0]!;
    await addRevision(tx, { orgId, decisionId: row.id, snapshot, message: line, authorUserId: null, surface: 'system', agent: null });
    await audit(tx, ctx.log, { orgId, who: 'the hub', what: 'decision.update', surface: 'system', target: `decision:${row.id}`, details: { ref, message: line } });
  });
}

/**
 * Makes the fix as the hub. Answers the line that says what changed and
 * how to put it back, or undefined when the record no longer says it.
 */
export async function hubReword(ctx: AppContext, orgId: string, w: Rewording, why: string): Promise<string | undefined> {
  const row = await placedById(ctx.db, orgId, w.recordId);
  if (!row) return undefined;
  const next = await reworded(ctx, orgId, fieldsOf(row), w);
  if (!next) return undefined;
  const back = w.related ? (w.use ? `put ${w.cited} back in its related list in place of ${w.use}` : `put ${w.cited} back in its related list`) : `write ${w.cited} again where it now says ${w.use}`;
  const line = `${why} The hub made this wording fix itself (VAN-3195). To undo it, ${back}.`;
  await hubWrite(ctx, orgId, row, next, line);
  return line;
}
