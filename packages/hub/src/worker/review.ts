/**
 * The nightly net under each space's reviews (Orchard decision 1008,
 * point 3). A document's review comes from the events that change it: a
 * save's draw, a source ingest's overlay, a release's redraw
 * (`doc-review.ts`). Each night this pass works every document out again
 * and compares with the review its last draw kept. A different version,
 * problem count, or drift is a missed event: logged, kept on the run's
 * summary as `missed`, and told to the space in one notice. The roadmap
 * items it works out again from their proof are missed events too, since
 * every ingest and draw already works them out. A document with no kept
 * review sets its baseline.
 *
 * Freshness is about time itself, so it stays on this clock: a document
 * whose bound boxes turned fresh or stale since its head was drawn gets an
 * overlay, which draws it dimmed as it is now.
 */
import { reworkWorkspace } from '../tracking/rework-passes.ts';
import type { AppContext } from '../context.ts';
import { audit } from '../audit.ts';
import { randomId } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { headVersion, listDocuments } from '../documents/repo.ts';
import { notify } from '../notify/notify.ts';
import { freshnessDays, observedForDocument } from './artifacts.ts';
import { freshnessKey, keptReview, writeReview, type Looked } from './doc-review.ts';
import { drawKey, enqueueDraws, type JobLog, type JobRow } from './jobs.ts';

/** The events whose draws keep each document's review; the net stands in for any of them that never came. */
export const NET_STANDS_IN_FOR = ['a save', 'a source ingest', 'a release redraw'] as const;

export interface DocumentReview {
  readonly name: string;
  readonly versionId: string | null;
  readonly errors: number;
  /** Mean layout score across views, 0 to 100. */
  readonly score: number;
  readonly drift: number;
}

export interface ReviewSummary {
  readonly documents: Record<string, DocumentReview>;
  readonly changed: readonly string[];
  /** What changed that no event raised: documents by id, and items the net worked out again by key. */
  readonly missed?: { readonly documents: readonly string[]; readonly items: readonly string[] };
  /** Documents queued to draw again because time turned a bound box fresh or stale. */
  readonly dimmed?: readonly string[];
}

export interface ReviewRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly started_at: Date;
  readonly finished_at: Date;
  readonly documents: number;
  readonly errors: number;
  readonly score_delta: number;
  readonly drift_delta: number;
  readonly summary: ReviewSummary;
}

export interface ReviewOutcome {
  readonly reviewId: string;
  readonly documents: number;
  readonly errors: number;
  readonly scoreDelta: number;
  readonly driftDelta: number;
  readonly changed: readonly string[];
  readonly missed: readonly string[];
  readonly dimmed: readonly string[];
}

export async function runReview(ctx: AppContext, job: JobRow, jlog: JobLog): Promise<ReviewOutcome> {
  const workspaceId = String(job.payload['workspaceId'] ?? '');
  const ws = await maybe<{ id: string; org_id: string; name: string; slug: string }>(ctx.db, 'select id, org_id, name, slug from workspaces where id = $1 and disabled_at is null', [workspaceId]);
  if (!ws) throw new Error(`space ${workspaceId} not found or disabled`);
  const log = ctx.log.child({ job: job.id, workspaceId, task: 'review' });
  const started = new Date();
  log.info('review.start', { standsInFor: NET_STANDS_IN_FOR });
  const reworked = await reworkWorkspace(ctx, ws.org_id, ws.id);
  if (reworked.length) log.warn('review.events.missed', { what: 'items', items: reworked });
  const previous = await maybe<ReviewRow>(ctx.db, 'select * from reviews where workspace_id = $1 order by started_at desc limit 1', [workspaceId]);
  const docs = await listDocuments(ctx.db, ws.id);
  const days = await freshnessDays(ctx, ws.id);
  // A draw still queued or running will keep its document's review itself: its change is not missed.
  const drawing = new Set((await ctx.db.query<{ key: string }>("select dedupe_key as key from jobs where org_id = $1 and dedupe_key = any($2::text[])", [ws.org_id, docs.map((d) => drawKey(d.id))])).map((r) => r.key));
  const documents: Record<string, DocumentReview> = {};
  const changed: string[] = [];
  const missed: string[] = [];
  const dimmed: string[] = [];
  let errors = 0;
  let scoreDelta = 0;
  let driftDelta = 0;
  for (const d of docs) {
    const head = await headVersion(ctx.db, d);
    let review: DocumentReview = { name: d.name, versionId: head?.id ?? null, errors: 0, score: 0, drift: 0 };
    if (head) {
      const observed = await observedForDocument(ctx, d, head);
      const r = await ctx.render.run('review', { yaml: head.yaml, imports: head.imports, observed: observed.model });
      for (const f of r.failedViews) log.warn('review.layout.failed', { documentId: d.id, viewId: f.viewId, error: f.error });
      review = { name: d.name, versionId: head.id, errors: r.errors, score: r.score, drift: r.drift };
      const looked: Looked = { ...review, versionId: head.id, freshness: freshnessKey(observed.model, d.bind_sources, new Date(), days) };
      const kept = await keptReview(ctx.db, d.id);
      const differs = kept && !drawing.has(drawKey(d.id)) && (kept.version_id !== looked.versionId || kept.errors !== looked.errors || kept.drift !== looked.drift);
      if (!kept || differs) await writeReview(ctx.db, d, looked, 'net');
      if (differs) {
        missed.push(d.id);
        log.warn('review.events.missed', { what: 'document', documentId: d.id, kept: { versionId: kept.version_id, errors: kept.errors, drift: kept.drift, by: kept.by, at: kept.reviewed_at }, found: { versionId: looked.versionId, errors: looked.errors, drift: looked.drift } });
      } else if (!kept) log.debug('review.baseline', { documentId: d.id });
      // Time turned a bound box fresh or stale since the head was drawn: draw it again, dimmed as it is now.
      if (kept && kept.freshness !== looked.freshness && d.bind_sources.length) dimmed.push(d.id);
    }
    documents[d.id] = review;
    errors += review.errors;
    const before = previous?.summary.documents[d.id];
    if (before) {
      scoreDelta += review.score - before.score;
      driftDelta += review.drift - before.drift;
      if (before.errors !== review.errors || before.score !== review.score || before.drift !== review.drift || before.versionId !== review.versionId) changed.push(d.id);
    } else changed.push(d.id);
  }
  if (dimmed.length) await enqueueDraws(ctx.db, { orgId: ws.org_id, kind: 'overlay', documentIds: dimmed, payload: { source: 'freshness' } });
  const finished = new Date();
  const reviewId = randomId();
  const summary: ReviewSummary = { documents, changed, missed: { documents: missed, items: reworked }, dimmed };
  await ctx.db.query('insert into reviews (id, org_id, workspace_id, started_at, finished_at, documents, errors, score_delta, drift_delta, summary) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [reviewId, ws.org_id, ws.id, started, finished, docs.length, errors, scoreDelta, driftDelta, JSON.stringify(summary)]);
  await audit(ctx.db, log, { orgId: ws.org_id, who: 'worker', what: 'workspace.review', surface: 'worker', target: `workspace:${ws.id}`, details: { reviewId, documents: docs.length, errors, scoreDelta, driftDelta, changed: changed.length, missed: missed.length, missedItems: reworked.length, dimmed: dimmed.length } });
  if (missed.length) {
    // A change no event raised is a blind spot in the events, told like a blind watch.
    const names = missed.map((id) => documents[id]?.name ?? id);
    await notify(ctx, { orgId: ws.org_id, workspaceId: ws.id, kind: 'review', title: `The nightly check of ${ws.name} found ${missed.length} change${missed.length === 1 ? '' : 's'} nothing reported`, body: `${names.slice(0, 10).join(', ')}${names.length > 10 ? ` and ${names.length - 10} more` : ''} changed without a save, a source refresh, or a release telling the hub. Each review is current now.`, link: `${ctx.config.PUBLIC_URL}/w/${ws.slug}` });
  }
  jlog.add('info', 'review complete', { reviewId, documents: docs.length, errors, scoreDelta, driftDelta, changed: changed.length, missed: missed.length, missedItems: reworked.length, dimmed: dimmed.length });
  log.info('review.end', { reviewId, documents: docs.length, errors, scoreDelta, driftDelta, changed: changed.length, missed: missed.length, missedItems: reworked.length, dimmed: dimmed.length, ms: finished.getTime() - started.getTime() });
  return { reviewId, documents: docs.length, errors, scoreDelta, driftDelta, changed, missed, dimmed };
}

export async function listReviews(ctx: AppContext, workspaceId: string, limit = 30): Promise<ReviewRow[]> {
  return ctx.db.query<ReviewRow>('select id, workspace_id, started_at, finished_at, documents, errors, score_delta, drift_delta, summary from reviews where workspace_id = $1 order by started_at desc limit $2', [workspaceId, Math.min(limit, 500)]);
}
