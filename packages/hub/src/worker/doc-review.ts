/**
 * Each document's own review (Orchard decision 1008, point 3): its head's
 * version, problem count, mean layout score, drift, and the grade of each
 * bound box, as the last draw of the head left them. Every draw of a head
 * writes it (a save, an overlay, a release redraw), so a review comes from
 * the event that changed the document; the nightly net writes it only for
 * what no event drew. A change in the problem count tells the space at
 * once; drift keeps its own notice from the overlay.
 */
import { createHash } from 'node:crypto';
import { freshness, type Drift, type ObservedModel } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import type { DocumentRow, VersionRow } from '../documents/repo.ts';
import { documentUrl } from '../decisions/backlinks.ts';
import { notify } from '../notify/notify.ts';
import { freshnessDays, observedForDocument, type RenderTrigger } from './artifacts.ts';

/** What wrote a review: the event whose draw did, or the net. */
export type ReviewedBy = RenderTrigger | 'net';

export interface KeptReview {
  readonly document_id: string;
  readonly version_id: string;
  readonly errors: number;
  readonly score: number;
  readonly drift: number;
  readonly freshness: string;
  readonly by: ReviewedBy;
  readonly reviewed_at: Date;
}

/** What one look at a document found: by a draw, or by the net. */
export interface Looked {
  readonly versionId: string;
  readonly errors: number;
  readonly score: number;
  readonly drift: number;
  readonly freshness: string;
}

export const driftTotal = (c: Drift['counts']): number => c.declaredNotObserved + c.observedNotDeclared + c.factMismatch;

/** The mean of a version's view scores, to one place, as the review task works it out. */
export const meanScore = (scores: Readonly<Record<string, number>>): number => {
  const all = Object.values(scores);
  return all.length ? Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 10) / 10 : 0;
};

/** The grade of each box the document binds, at `now`, as one digest: the same grades give the same text. */
export function freshnessKey(model: ObservedModel, binds: readonly string[], now: Date, days: number): string {
  const grades = freshness(model, now, days);
  const lines = Object.values(model.entities)
    .filter((e) => binds.includes(e.source))
    .map((e) => `${e.key}=${grades[e.key] ?? ''}`)
    .sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 32);
}

/** The grades of a document's bound boxes now, read as its draw reads them. */
export async function freshnessNow(ctx: AppContext, doc: DocumentRow, version: Pick<VersionRow, 'yaml' | 'imports'>, observed?: ObservedModel): Promise<string> {
  const model = observed ?? (await observedForDocument(ctx, doc, version)).model;
  return freshnessKey(model, doc.bind_sources, new Date(), await freshnessDays(ctx, doc.workspace_id));
}

export async function keptReview(db: Db, documentId: string): Promise<KeptReview | undefined> {
  return maybe<KeptReview>(db, 'select document_id, version_id, errors, score, drift, freshness, by, reviewed_at from document_reviews where document_id = $1', [documentId]);
}

/** Writes a document's review; answers the one it replaced. */
export async function writeReview(db: Db, doc: Pick<DocumentRow, 'id' | 'org_id' | 'workspace_id'>, looked: Looked, by: ReviewedBy): Promise<KeptReview | undefined> {
  const before = await keptReview(db, doc.id);
  await db.query(
    `insert into document_reviews (document_id, org_id, workspace_id, version_id, errors, score, drift, freshness, by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (document_id) do update set version_id = excluded.version_id, errors = excluded.errors, score = excluded.score, drift = excluded.drift, freshness = excluded.freshness, by = excluded.by, reviewed_at = now()`,
    [doc.id, doc.org_id, doc.workspace_id, looked.versionId, looked.errors, looked.score, looked.drift, looked.freshness, by],
  );
  return before;
}

/**
 * Keeps the review a draw of a document's head left, from what the draw
 * stored: the version's problem count and scores, and the drift it found.
 * A draw of an older version keeps nothing. A changed problem count tells
 * the space.
 */
export async function keepReview(ctx: AppContext, doc: DocumentRow, version: Pick<VersionRow, 'id' | 'yaml' | 'imports'>, o: { readonly drift: Drift['counts']; readonly by: RenderTrigger; readonly observed?: ObservedModel }): Promise<void> {
  const head = await maybe<{ errors: number | null; scores: Record<string, number> }>(ctx.db, 'select v.errors, v.scores from documents d join versions v on v.id = d.head_version_id where d.id = $1 and d.head_version_id = $2', [doc.id, version.id]);
  if (!head) return;
  const looked: Looked = { versionId: version.id, errors: head.errors ?? 0, score: meanScore(head.scores), drift: driftTotal(o.drift), freshness: await freshnessNow(ctx, doc, version, o.observed) };
  const before = await writeReview(ctx.db, doc, looked, o.by);
  ctx.log.debug('review.kept', { documentId: doc.id, versionId: version.id, by: o.by, errors: looked.errors, score: looked.score, drift: looked.drift });
  if (!before || before.errors === looked.errors) return;
  const ws = await maybe<{ slug: string }>(ctx.db, 'select slug from workspaces where id = $1', [doc.workspace_id]);
  const n = looked.errors;
  await notify(ctx, {
    orgId: doc.org_id,
    workspaceId: doc.workspace_id,
    kind: 'review',
    title: n ? `${doc.name} has ${n} problem${n === 1 ? '' : 's'}` : `${doc.name} has no problems now`,
    body: `It had ${before.errors} problem${before.errors === 1 ? '' : 's'} before this ${o.by === 'save' ? 'save' : o.by === 'overlay' ? 'refresh from its sources' : o.by === 'pictures' ? 'drawing of its slides' : 'redraw for a new release'}.`,
    ...(ws ? { link: `${ctx.config.PUBLIC_URL}${documentUrl(ws.slug, doc.slug)}` } : {}),
  });
  ctx.log.info('review.problems.changed', { documentId: doc.id, by: o.by, before: before.errors, now: n });
}
