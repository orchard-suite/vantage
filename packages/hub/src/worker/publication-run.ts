/**
 * The publication-run job: refuse a publication an admin has not let
 * run, then produce the artifacts of the document's head version, or a
 * bundle's static site (VAN-3089), stamp them, hand them to the target through @vantage/publish
 * with the org's secret resolver, record the run, audit it, and notify the
 * workspace when it failed. A site passes its checks first, the estate's
 * own among them; when one finds anything nothing ships, and the bundle's
 * stewards hear what failed and where.
 */
import { ChecksFailed, commandCheck, CommandChecksSchema, findingText, runPublication, type Check, type PublishResult } from '@vantage/publish';
import type { AppContext } from '../context.ts';
import { staysIn } from '../areas/area.ts';
import { audit } from '../audit.ts';
import { randomId } from '../crypto.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { notify } from '../notify/notify.ts';
import { blockedReason, publicationById, recordPublicationRun, toPublication, type PublicationRow } from '../publishing/repo.ts';
import { hubProducer } from '../publishing/producer.ts';
import { siteProducer } from '../publishing/site.ts';
import { bundleById } from '../bundles/repo.ts';
import { notifyBundle } from '../bundles/notify.ts';
import type { Producer, Stamp } from '@vantage/publish';
import { secretResolver } from '../secrets.ts';
import type { JobLog, JobRow } from './jobs.ts';

export interface PublicationOutcome {
  readonly publicationId: string;
  /** The document's version it sent; none for a bundle's site, which sends each document at its own. */
  readonly versionId: string | null;
  readonly written: number;
  readonly skipped: number;
  readonly warnings: number;
}

export async function runPublicationJob(ctx: AppContext, job: JobRow, jlog: JobLog): Promise<PublicationOutcome> {
  const publicationId = String(job.payload['publicationId'] ?? '');
  const trigger = String(job.payload['trigger'] ?? 'manual');
  const pub = await publicationById(ctx.db, publicationId);
  if (!pub) throw new Error(`publication ${publicationId} not found`);
  const blocked = blockedReason(pub, ctx.config.PUBLICATION_APPROVAL);
  if (blocked) {
    ctx.log.warn('publication.blocked', { publicationId: pub.id, approval: pub.approval, trigger });
    throw new Error(blocked);
  }
  return publish(ctx, pub, { trigger, jobId: job.id, who: String(job.payload['who'] ?? 'worker'), jlog });
}

export async function publish(ctx: AppContext, pub: PublicationRow, opts: { trigger: string; jobId: string | null; who: string; jlog: JobLog }): Promise<PublicationOutcome> {
  const log = ctx.log.child({ publicationId: pub.id, documentId: pub.document_id, bundleId: pub.bundle_id, target: pub.target, trigger: opts.trigger });
  const started = new Date();
  log.info('publication.start', { formats: pub.formats, views: pub.views, audience: pub.audience });
  const ws = await ctx.db.query<{ slug: string; level: string | null }>('select slug, level from workspaces where id = $1', [pub.workspace_id]);
  // A publication made before its workspace became restricted never runs again (VAN-2023).
  if (ws[0]) staysIn(ws[0], 'a publication');
  const warnings: string[] = [];
  const onWarning = (m: string): void => void warnings.push(m);
  const { producer, stamp, versionId, what } = pub.bundle_id ? await siteSource(ctx, pub, started, onWarning) : await documentSource(ctx, pub, started, onWarning);
  let result: PublishResult | undefined;
  let error: string | undefined;
  try {
    result = await runPublication(toPublication(pub), stamp, producer, ctx.targets, { secrets: secretResolver(ctx.db, ctx.config.SECRETS_KEY, pub.org_id, log), log, now: () => new Date(), fetch: ctx.fetch, hub: ctx.config.PUBLIC_URL, checks: siteChecks(ctx) });
  } catch (err) {
    error = (err as Error).message;
    log.error('publication.failed', { error: err as Error });
    if (err instanceof ChecksFailed && pub.bundle_id) await tellStewards(ctx, pub, what, err);
  }
  const finished = new Date();
  const written = result?.written ?? [];
  const skipped = result?.skipped ?? [];
  const status = error ? 'failed' : 'ok';
  await recordPublicationRun(ctx.db, { id: randomId(), orgId: pub.org_id, publication_id: pub.id, job_id: opts.jobId, trigger: opts.trigger, status, version_id: versionId, started_at: started, finished_at: finished, written: [...written], skipped: [...skipped, ...warnings.map((w) => ({ artifact: '-', reason: w }))], error: error ?? null });
  await audit(ctx.db, log, { orgId: pub.org_id, who: opts.who, what: 'publication.run', surface: opts.jobId ? 'worker' : 'api', target: `publication:${pub.id}`, details: { trigger: opts.trigger, status, versionId, written: written.length, skipped: skipped.length, audience: pub.audience, target: pub.target } });
  for (const w of warnings) opts.jlog.add('warn', w);
  opts.jlog.add(error ? 'error' : 'info', error ? `publication failed: ${error}` : 'publication complete', { written: written.length, skipped: skipped.length });
  if (error) {
    await notify(ctx, { orgId: pub.org_id, workspaceId: pub.workspace_id, kind: 'publication-failed', title: `Publication ${pub.name} failed`, body: `${what} to ${pub.target}: ${error}`, ...(stamp.liveUrl ? { link: stamp.liveUrl } : {}) });
    log.info('publication.end', { status, ms: finished.getTime() - started.getTime() });
    throw new Error(error);
  }
  log.info('publication.end', { status, written: written.length, skipped: skipped.length, warnings: warnings.length, ms: finished.getTime() - started.getTime() });
  return { publicationId: pub.id, versionId, written: written.length, skipped: skipped.length, warnings: warnings.length };
}

interface Source {
  readonly producer: Producer;
  readonly stamp: Stamp;
  readonly versionId: string | null;
  /** What it sends, for a person: the document's name, or the bundle's. */
  readonly what: string;
}

/** A document's head version, in the publication's formats. */
async function documentSource(ctx: AppContext, pub: PublicationRow, started: Date, onWarning: (m: string) => void): Promise<Source> {
  const doc = pub.document_id ? await documentById(ctx.db, pub.document_id) : undefined;
  if (!doc) throw new Error(`document ${pub.document_id} not found`);
  const version = await headVersion(ctx.db, doc);
  if (!version) throw new Error(`document ${doc.slug} has no versions to publish`);
  const slug = (await ctx.db.query<{ slug: string }>('select slug from workspaces where id = $1', [doc.workspace_id]))[0]?.slug ?? doc.workspace_id;
  const stamp = { title: doc.name, version: version.id, publishedAt: started.toISOString(), liveUrl: `${ctx.config.PUBLIC_URL}/w/${slug}/${doc.slug}` };
  return { producer: hubProducer(ctx, { document: doc, version, stamp, onWarning }), stamp, versionId: version.id, what: doc.name };
}

/** A bundle as a static site, at the address its publication names. */
async function siteSource(ctx: AppContext, pub: PublicationRow, started: Date, onWarning: (m: string) => void): Promise<Source> {
  const bundle = pub.bundle_id ? await bundleById(ctx.db, pub.bundle_id) : undefined;
  if (!bundle) throw new Error(`bundle ${pub.bundle_id} not found`);
  if (!pub.site) throw new Error(`publication ${pub.id} names no site`);
  const stamp = { title: bundle.name, version: started.toISOString(), publishedAt: started.toISOString(), liveUrl: pub.site.url };
  return { producer: siteProducer(ctx, { bundle, site: pub.site, stamp, onWarning }), stamp, versionId: null, what: bundle.name };
}

/** The estate's own checks a site passes, from the hub's settings. */
function siteChecks(ctx: AppContext): Check[] {
  return ctx.config.SITE_CHECKS ? CommandChecksSchema.parse(JSON.parse(ctx.config.SITE_CHECKS)).map(commandCheck) : [];
}

/** Tells a bundle's stewards that its site did not ship, with each finding and where it is. */
async function tellStewards(ctx: AppContext, pub: PublicationRow, what: string, failed: ChecksFailed): Promise<void> {
  const bundle = await bundleById(ctx.db, pub.bundle_id!);
  if (!bundle) return;
  const shown = failed.findings.slice(0, 20).map((f) => `- ${findingText(f)}`);
  const more = failed.findings.length > shown.length ? [`- and ${failed.findings.length - shown.length} more`] : [];
  const text = [`Nothing was sent to ${pub.site?.url ?? pub.target}. Each check that found something, and where:`, ...shown, ...more].join('\n');
  await notifyBundle(ctx, bundle, { to: 'stewards', kind: 'publication-failed', title: `${what}: its site did not ship`, text });
}
