/**
 * Folding one batch into a source's observed model: apply the org's
 * mapping, merge against the stored model, store model and run, audit,
 * and queue an overlay for every document of its workspace bound to it.
 * The ingest job, fed by the push endpoint, ends here.
 */
import { keepChecks } from '../tracking/checks.ts';
import { applyMapping, emptyObserved, mergeObserved, type Batch, type ObservedModel } from '@vantage/connectors';
import { movedBy, redraws } from './redraw.ts';
import type { AppContext } from '../context.ts';
import { audit } from '../audit.ts';
import { randomId } from '../crypto.ts';
import { documentsBindingAny, documentsBoundTo } from '../documents/repo.ts';
import { enqueueDraw } from '../worker/jobs.ts';
import { reworkSource } from '../tracking/rework-passes.ts';
import { measureFromSource } from '../tracking/measure.ts';
import { keepDeployments, reworkFailed, readNewDeployments } from '../tracking/deployments.ts';
import { orgTiers, unmapped } from '../tracking/tiers.ts';
import { keepSwitches } from '../tracking/switches.ts';
import { linkCommits } from '../tracking/commits.ts';
import { tieCommits } from '../catalog/feature-ties.ts';
import { settleShips } from '../tracking/ship-waits.ts';
import { askAgain, settleChecks } from '../tracking/commit-check.ts';
import { keepHistory, readHistory } from './history.ts';
import { refreshCode } from '../pages/fresh.ts';
import { refreshAuthors } from '../estate/keep.ts';
import { queueDetectors } from '../insights/queue.ts';
import { missedPushes } from './forge-heard.ts';
import { keepShipments } from '../tracking/shipped.ts';
import { keepCommits } from '../analytics/commits.ts';
import { keepMirror, mirrorTickets, settleStandard } from './mirror.ts';
import { fillMirror } from './mirror-fill.ts';
import { applyTrackerSetup, type SetupResult } from './mirror-setup.ts';
import { keepMoveReport } from './move-report.ts';
import { mirrorWiki } from './wiki-mirror.ts';
import { fillFromCatalog } from '../scopes/catalog.ts';
import { keepTime } from '../time/system.ts';
import { keepIntake, queueIntakePass } from '../jobs/intake-queue.ts';
import { applyAnswers } from '../tracking/answers.ts';
import { activeMapping, recordRun, updateObservedModel, type RunCounts, type RunTrigger, type SourceRow } from './repo.ts';

export interface IngestInput {
  readonly source: SourceRow;
  readonly batch: Batch;
  readonly trigger: RunTrigger;
  readonly startedAt: Date;
  readonly jobId: string | null;
  readonly who: string;
  /** Warnings from before the merge (connector, conversion). */
  readonly warnings?: readonly string[];
}

export interface IngestResult {
  readonly runId: string;
  readonly counts: RunCounts;
  readonly warnings: readonly string[];
  readonly modelVersion: number;
  readonly overlayJobs: readonly string[];
}

export async function ingestBatch(ctx: AppContext, input: IngestInput): Promise<IngestResult> {
  const { source } = input;
  const log = ctx.log.child({ sourceId: source.id, source: source.slug, trigger: input.trigger });
  log.info('ingest.start', { entities: input.batch.entities.length, relations: input.batch.relations.length, partial: input.batch.partial ?? false });
  const warnings = [...(input.warnings ?? []), ...(input.batch.warnings ?? [])];
  if (input.batch.setup || input.batch.tickets?.length || input.batch.filled) {
    // A Jira mirror's mapping is brought up to the standard labels before anything reads it: a ~ written before it knew of one goes.
    await settleStandard(ctx, source).catch((err: unknown) => warnings.push(`the mapping was not brought up to the standard labels: ${(err as Error).message}`));
  }
  let kept: SetupResult | undefined;
  if (input.batch.setup) {
    // A mirror's tracker setup comes first (VAN-3052): its workflow and boards, and the mapping its tickets are written by.
    kept = await applyTrackerSetup(ctx, source, input.batch.setup).catch((err: unknown) => (warnings.push(`the tracker's setup was not kept: ${(err as Error).message}`), undefined));
    if (kept) log.info('ingest.setup', { drawn: kept.drawn, remapped: kept.remapped, views: kept.views, lines: kept.lines.length });
  }
  if (input.batch.tickets?.length) {
    // A mirror's tickets are written into its workspace (VAN-3076); a ticket that failed is this run's warning.
    const mirrored = await mirrorTickets(ctx, source, input.batch.tickets, input.batch.observed);
    warnings.push(...mirrored.warnings, ...Object.entries(mirrored.unmapped).map(([what, values]) => `the mapping does not place ${what}: ${Object.keys(values).slice(0, 10).join(', ')}`));
    log.info('ingest.mirrored', { created: mirrored.created, changed: mirrored.changed, unchanged: mirrored.unchanged, left: mirrored.left, notes: mirrored.notes, files: mirrored.files, linked: mirrored.linked, missed: mirrored.missed.length });
  } else if (input.batch.setup) {
    // A run that brought no ticket still declares the labels new to its mirror, so their fill starts, and gives its items their parents, however quiet the project.
    const kept = await keepMirror(ctx, source).catch((err: unknown) => (warnings.push(`labels and parents not kept: ${(err as Error).message}`), undefined));
    if (kept?.declared.length || kept?.linked) log.info('ingest.mirror.kept', { declared: kept.declared, linked: kept.linked });
  }
  if (input.batch.filled) {
    // A fill writes only the labels of the fields it read, onto items the mirror holds; it counts no ticket as new or changed.
    const filled = await fillMirror(ctx, source, input.batch.filled);
    warnings.push(...filled.warnings);
    log.info('ingest.filled', { fields: input.batch.filled.fields, filled: filled.filled, unchanged: filled.unchanged, unheld: filled.unheld, done: filled.done.length > 0 });
  }
  if (input.batch.setup && kept) {
    // The move report counts the items, so it comes after the run's tickets are written.
    await keepMoveReport(ctx, source, input.batch.setup, kept.outcome).catch((err: unknown) => warnings.push(`the move report was not kept: ${(err as Error).message}`));
  }
  let wrote: Pick<RunCounts, 'pagesWritten' | 'pagesAsItems'> = {};
  if (input.batch.wiki) {
    // A Confluence mirror's tree and pages are written into its workspace (VAN-3202); a page that failed is this run's warning.
    const wiki = await mirrorWiki(ctx, source, input.batch.wiki, input.batch.observed);
    warnings.push(...wiki.warnings);
    wrote = { pagesWritten: wiki.written, pagesAsItems: wiki.items };
    log.info('ingest.wiki', { folders: wiki.folders, made: wiki.made, written: wiki.written, items: wiki.items, restricted: wiki.restricted });
  }
  if (input.batch.changes?.length) {
    // A head that moved with no push heard since the read before is a missed forge event, kept on this run's warnings.
    const reads = await Promise.all(input.batch.changes.map(async (now) => ({ before: await readHistory(ctx, source.org_id, now.repository), now })));
    warnings.push(...(await missedPushes(ctx, source.org_id, reads)));
    await keepHistory(ctx, source.org_id, source.slug, input.batch.observed, input.batch.changes);
    // The pages that rest on this code are read against it, and the ones it left behind become work (VAN-3047).
    for (const c of input.batch.changes) {
      await refreshCode(ctx, source.org_id, c.repository);
      await refreshAuthors(ctx, source.org_id, c.repository);
    }
    await queueDetectors(ctx, source.org_id);
    // Every commit on a default branch counts for its author by day (VAN-3098), named item or not.
    const counted = await keepCommits(ctx.db, source, input.batch.changes);
    if (counted.kept) log.info('ingest.commits.counted', { kept: counted.kept, days: counted.days });
    // A commit's Feature line ties it to what it changed (VAN-3201); an id no feature has is this run's warning.
    warnings.push(...(await tieCommits(ctx, source.org_id, input.batch.changes)));
    // A commit's Work trailers link it to its items as proof (VAN-3026); a key no item has is this run's warning.
    const commits = await linkCommits(ctx, source.org_id, input.batch.changes, input.batch.observed);
    warnings.push(...commits.unknown);
    if (commits.linked.length || commits.unknown.length) log.info('ingest.commits.linked', { linked: commits.linked.length, unknown: commits.unknown.length, moved: commits.moved });
    // A commit a person named is proof once this run checked it on its branch (VAN-3037).
    const checked = await settleChecks(ctx, source, input.batch.changes);
    if (checked.linked.length || checked.refused) log.info('ingest.commits.checked', { linked: checked.linked.length, refused: checked.refused });
    // A commit that is proof with no release, and has left this run's history, is checked on the next run (VAN-3057).
    const again = await askAgain(ctx, source, input.batch.changes);
    if (again) log.info('ingest.commits.asked-again', { commits: again });
    // A wait on a release or a pipeline ends with the run that sees it end, and the session that waited is woken.
    const shipped = await settleShips(ctx, source.org_id, input.batch.changes);
    if (shipped) log.info('ingest.ships.ended', { waits: shipped });
    // A release that touched files a box is tied to moves the ground under work approved on that box (VAN-0007).
    await keepShipments(ctx, source.org_id, input.batch.changes);
  }
  if (input.batch.deployments?.length) {
    // Deployments a catalog recorded are delivery evidence (VAN-3059): kept here, read against commits by the code readers.
    const { fresh, failed } = await keepDeployments(ctx.db, source, input.batch.deployments);
    // A name no binding maps to a tier is listed on the run (VAN-3171): a path never sees its deployments.
    const loose = unmapped(input.batch.deployments, await orgTiers(ctx.db, source.org_id));
    if (loose.length) warnings.push(`the binding's deployments.tiers maps no tier for ${loose.slice(0, 10).join(', ')}${loose.length > 10 ? ` and ${loose.length - 10} more` : ''}, so no delivery path reads those deployments`);
    const queued = await readNewDeployments(ctx, source.org_id, fresh);
    // A failed one is evidence too: work waiting on it goes back now (VAN-3064).
    const sentBack = await reworkFailed(ctx, source.org_id, failed);
    log.info('ingest.deployments.kept', { deployments: input.batch.deployments.length, repositories: fresh.length, readersQueued: queued, failed: failed.length, sentBack: sentBack.length });
  }
  if (input.batch.checks?.length) {
    // A named check's answers are evidence on their items (VAN-3063): each kept as an event, and each item worked out again.
    const checked = await keepChecks(ctx, source, input.batch.checks);
    warnings.push(...checked.warnings);
    log.info('ingest.checks.kept', { answers: input.batch.checks.length, kept: checked.kept, moved: checked.moved.length });
  }
  if (input.batch.switches?.length) {
    // A switch store's switches are evidence on the items they name (VAN-3171): each change kept as an event, and each item worked out again.
    const switched = await keepSwitches(ctx, source, input.batch.switches);
    warnings.push(...switched.warnings);
    log.info('ingest.switches.kept', { switches: input.batch.switches.length, kept: switched.kept, moved: switched.moved.length });
  }
  if (input.batch.time) {
    // A time system's whole periods replace what the source held for them (VAN-3097).
    const kept = await keepTime(ctx.db, source, input.batch.time);
    log.info('ingest.time.kept', { system: input.batch.time.system, periods: input.batch.time.periods.length, ...kept });
  }
  if (input.batch.intake) {
    // Requests filed on another hub for this space (VAN-3213): the hub keeps exactly this read, and a job on intake writes their work.
    const kept = await keepIntake(ctx.db, source, input.batch.intake, new Date(input.batch.observed));
    await queueIntakePass(ctx.db, source.org_id);
    log.info('ingest.intake.kept', kept);
  }
  if (input.batch.answers?.length) {
    // Work on another hub that came from requests here is their proof, and accepts each that needs nothing more (VAN-3213).
    const answered = await applyAnswers(ctx, source, input.batch.answers);
    log.info('ingest.answers', { answers: input.batch.answers.length, linked: answered.linked, accepted: answered.accepted, waiting: answered.waiting });
  }
  let batch: Batch = input.batch.source === source.slug ? input.batch : { ...input.batch, source: source.slug };
  if (input.batch.source !== source.slug) log.debug('ingest.source.renamed', { from: input.batch.source, to: source.slug });
  const mapping = await activeMapping(ctx.db, source);
  if (mapping) {
    const mapped = applyMapping(batch, mapping.mapping, log);
    batch = mapped.batch;
    warnings.push(...mapped.warnings);
    log.info('ingest.mapped', { mappingId: mapping.row.id, mapping: mapping.row.name, entities: batch.entities.length, warnings: mapped.warnings.length });
  } else log.debug('ingest.unmapped', { reason: 'no mapping for this source' });
  let before: ObservedModel = emptyObserved();
  const merged = await updateObservedModel(ctx.db, source, batch, (previous) => ((before = previous), mergeObserved(previous, batch, log, { retainMissingDays: ctx.config.OBSERVED_RETENTION_DAYS })));
  if (merged.stale !== undefined) {
    warnings.push(`batch is stale and changed nothing: ${merged.stale}`);
    const runId = randomId();
    const counts: RunCounts = { entities: batch.entities.length, relations: batch.relations.length, appeared: 0, vanished: 0, returned: 0, factChanges: 0, documentsOverlaid: 0, ...wrote };
    await recordRun(ctx.db, { id: runId, orgId: source.org_id, source_id: source.id, job_id: input.jobId, trigger: input.trigger, status: 'ok', started_at: input.startedAt, finished_at: new Date(), counts, warnings, error: null });
    log.warn('ingest.stale', { runId, reason: merged.stale });
    return { runId, counts, warnings, modelVersion: 0, overlayJobs: [] };
  }
  const modelVersion = merged.version;
  log.info('ingest.stored', { modelVersion, rowsWritten: merged.written });
  // Items that point past this connector's own entities (another connector's key, or a fact) can land on any bound document.
  const own = `@${source.slug}:`;
  const wide = Object.values(merged.model.items ?? {}).some((i) => i.source === source.slug && !i.key.includes(own)) || merged.changes.items.closed.some((k) => !k.includes(own));
  const reading = wide ? await documentsBindingAny(ctx.db, source.workspace_id) : await documentsBoundTo(ctx.db, source.workspace_id, source.slug);
  if (wide) log.debug('ingest.items.wide', { documents: reading.length, opened: merged.changes.items.opened.length, closed: merged.changes.items.closed.length });
  // Only a document whose read of the source moved draws again.
  const moved = movedBy(source.slug, before, merged.model, merged.changes, new Date(batch.observed), ctx.config.FRESHNESS_DAYS);
  const bound = reading.filter((d) => redraws(d.bind_detail, source.slug, moved));
  log.info('ingest.redraw', { reading: reading.length, redrawn: bound.length, movedKeys: moved.keys.size, items: moved.items, any: moved.any });
  const overlayJobs: string[] = [];
  for (const doc of bound) {
    overlayJobs.push(await enqueueDraw(ctx.db, { orgId: source.org_id, kind: 'overlay', documentId: doc.id, payload: { source: source.slug } }));
  }
  const counts: RunCounts = {
    entities: batch.entities.length,
    relations: batch.relations.length,
    appeared: merged.changes.appeared.length,
    vanished: merged.changes.vanished.length,
    returned: merged.changes.returned.length,
    factChanges: merged.changes.facts.length,
    itemsOpen: Object.values(merged.model.items ?? {}).filter((i) => i.source === source.slug).length,
    itemsOpened: merged.changes.items.opened.length,
    itemsClosed: merged.changes.items.closed.length,
    documentsOverlaid: bound.length,
    ...wrote,
  };
  const runId = randomId();
  await recordRun(ctx.db, { id: runId, orgId: source.org_id, source_id: source.id, job_id: input.jobId, trigger: input.trigger, status: 'ok', started_at: input.startedAt, finished_at: new Date(), counts, warnings, error: null });
  await audit(ctx.db, log, { orgId: source.org_id, who: input.who, what: 'source.run', surface: 'worker', target: `connector:${source.id}`, details: { runId, trigger: input.trigger, status: 'ok', ...counts, warnings: warnings.length, modelVersion } });
  // The organization's scope tree may come from this connector: its copy follows what was just stored.
  if (batch.entities.length) await fillFromCatalog(ctx, source.org_id, source).catch((err: unknown) => log.warn('ingest.scopes.failed', { error: (err as Error).message }));
  // A ticket this connector reads may be a roadmap item's proof: the item moves when the ticket opens or closes.
  const reworked = await reworkSource(ctx, source.org_id, source.id);
  if (reworked.length) log.info('ingest.items.reworked', { items: reworked });
  // A goal whose measure reads this connector's facts takes the value it just stored (VAN-3085).
  const measured = await measureFromSource(ctx, source).catch((err: unknown) => {
    log.warn('ingest.goals.failed', { error: (err as Error).message });
    return [] as string[];
  });
  if (measured.length) log.info('ingest.goals.measured', { items: measured });
  log.info('ingest.end', { runId, modelVersion, ...counts, warnings: warnings.length, overlayJobs: overlayJobs.length });
  return { runId, counts, warnings, modelVersion, overlayJobs };
}

/** Records a run that failed before anything merged, and audits it. */
export async function recordFailedRun(ctx: AppContext, input: Omit<IngestInput, 'batch'>, error: string): Promise<string> {
  const runId = randomId();
  await recordRun(ctx.db, { id: runId, orgId: input.source.org_id, source_id: input.source.id, job_id: input.jobId, trigger: input.trigger, status: 'failed', started_at: input.startedAt, finished_at: new Date(), counts: {}, warnings: input.warnings ?? [], error });
  await audit(ctx.db, ctx.log, { orgId: input.source.org_id, who: input.who, what: 'source.run', surface: 'api', target: `connector:${input.source.id}`, details: { runId, trigger: input.trigger, status: 'failed', error } });
  ctx.log.warn('ingest.failed', { sourceId: input.source.id, runId, trigger: input.trigger, error });
  return runId;
}
