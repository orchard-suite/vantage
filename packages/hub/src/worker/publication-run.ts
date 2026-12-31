/**
 * The publication-run job: refuse a publication an admin has not let
 * run, then produce the artifacts of the document's head version, or a
 * bundle's static site (VAN-3089), stamp them, hand them to the target through @vantage/publish
 * with the org's secret resolver, record the run, audit it, and notify the
 * workspace when it failed. A site passes its checks first, the estate's
 * own among them; when one finds anything nothing ships, and the bundle's
 * stewards hear what failed and where. A site's run is one of four acts:
 * publish draws what changed and sends it all; a steward's pull sends the
 * last send again less what is held, dark sends one page that says the
 * site is down, and back sends an earlier send again. Each keeps its
 * manifest once the destination has it.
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
import { buildRecipe, darkSite, lessHeld, siteArtifacts, siteProducer, type SiteBuild } from '../publishing/site.ts';
import { lastLit, manifestById, manifestsOf, saveManifest, type ManifestRow, type SiteAct } from '../publishing/site-manifest.ts';
import { bundleById } from '../bundles/repo.ts';
import { notifyBundle } from '../bundles/notify.ts';
import type { Producer, RunContext, Stamp } from '@vantage/publish';
import { publicFetch } from '../guard/outbound.ts';
import { secretResolver } from '../secrets.ts';
import type { JobLog, JobRow } from './jobs.ts';
import { hubPolicy } from '../hub-settings.ts';
import { workspaceById } from '../workspace-by-id.ts';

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
  const act = siteActOf(job.payload['act']);
  // A steward takes a site down, or a thing off it, even while an admin has it stopped; nothing new goes out, and only to where an admin said it may.
  const blocked = act === 'pull' || act === 'dark' ? (pub.held && !pub.cleared ? 'no admin has approved where this publication sends now' : undefined) : blockedReason(pub, (await hubPolicy(ctx, pub.org_id)).PUBLICATION_APPROVAL);
  if (blocked) {
    ctx.log.warn('publication.blocked', { publicationId: pub.id, approval: pub.approval, trigger });
    throw new Error(blocked);
  }
  const manifest = typeof job.payload['manifest'] === 'string' ? job.payload['manifest'] : undefined;
  return publish(ctx, pub, { trigger, jobId: job.id, who: String(job.payload['who'] ?? 'worker'), jlog, act, ...(manifest ? { manifest } : {}) });
}

/**
 * What a run may reach. Where an admin approved exactly this destination: any
 * address, with the stored secrets it names. Otherwise a public address, and
 * no secret. Never the hub's own environment, which holds its keys.
 */
function reach(ctx: AppContext, pub: PublicationRow, log: AppContext['log']): Pick<RunContext, 'fetch' | 'secrets'> {
  if (pub.cleared) return { fetch: ctx.fetch, secrets: secretResolver(ctx.db, ctx.config.SECRETS_KEY, pub.org_id, log, null) };
  return {
    fetch: publicFetch(ctx.fetch),
    secrets: async (ref) => {
      throw new Error(`secret ${ref} is read only once an admin approves this publication`);
    },
  };
}

const SITE_ACTS: readonly SiteAct[] = ['publish', 'pull', 'dark', 'back'];
const siteActOf = (v: unknown): SiteAct => (SITE_ACTS.includes(v as SiteAct) ? (v as SiteAct) : 'publish');

export interface PublishOptions {
  readonly trigger: string;
  readonly jobId: string | null;
  readonly who: string;
  readonly jlog: JobLog;
  /** For a site: what to do; publish by default. */
  readonly act?: SiteAct;
  /** With back: the send to send again; the one before the last by default. */
  readonly manifest?: string;
}

export async function publish(ctx: AppContext, pub: PublicationRow, opts: PublishOptions): Promise<PublicationOutcome> {
  const log = ctx.log.child({ publicationId: pub.id, documentId: pub.document_id, bundleId: pub.bundle_id, target: pub.target, trigger: opts.trigger });
  const started = new Date();
  log.info('publication.start', { formats: pub.formats, views: pub.views, audience: pub.audience });
  const ws = await ctx.db.query<{ slug: string; level: string | null; area_of: string | null }>('select slug, level, area_of from workspaces where id = $1', [pub.workspace_id]);
  // A publication made before its workspace became restricted, or its document moved into an area, never runs again (VAN-2023).
  if (ws[0]) staysIn(ws[0], 'a publication');
  const warnings: string[] = [];
  const onWarning = (m: string): void => void warnings.push(m);
  const { producer, stamp, versionId, what, unchecked, skip, after } = pub.bundle_id ? await siteSource(ctx, pub, started, onWarning, opts) : await documentSource(ctx, pub, started, onWarning);
  if (skip) {
    // Nothing to send, and nothing wrong: the run says why.
    await recordPublicationRun(ctx.db, { id: randomId(), orgId: pub.org_id, publication_id: pub.id, job_id: opts.jobId, trigger: opts.trigger, status: 'ok', version_id: null, started_at: started, finished_at: new Date(), written: [], skipped: [{ artifact: '-', reason: skip }], error: null });
    opts.jlog.add('info', `publication skipped: ${skip}`);
    log.info('publication.skipped', { reason: skip });
    return { publicationId: pub.id, versionId: null, written: 0, skipped: 1, warnings: 0 };
  }
  let result: PublishResult | undefined;
  let error: string | undefined;
  try {
    result = await runPublication(toPublication(pub), stamp, producer, ctx.targets, { ...reach(ctx, pub, log), log, now: () => new Date(), hub: ctx.config.PUBLIC_URL, checks: siteChecks(ctx), ...(unchecked ? { unchecked } : {}) });
    if (after && result.written.length && !result.skipped.length) await after();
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
  await audit(ctx.db, log, { orgId: pub.org_id, who: opts.who, what: 'publication.run', surface: opts.jobId ? 'worker' : 'api', target: `publication:${pub.id}`, details: { trigger: opts.trigger, status, versionId, written: written.length, skipped: skipped.length, audience: pub.audience, target: pub.target, ...(pub.bundle_id ? { act: opts.act ?? 'publish' } : {}) } });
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
  /** Sends without the checks: what it sends passed before. */
  readonly unchecked?: boolean;
  /** Why there is nothing to send. */
  readonly skip?: string;
  /** Keeps what was sent, once the destination has all of it. */
  readonly after?: () => Promise<void>;
}

/** A document's head version, in the publication's formats. */
async function documentSource(ctx: AppContext, pub: PublicationRow, started: Date, onWarning: (m: string) => void): Promise<Source> {
  const doc = pub.document_id ? await documentById(ctx.db, pub.document_id) : undefined;
  if (!doc) throw new Error(`document ${pub.document_id} not found`);
  const version = await headVersion(ctx.db, doc);
  if (!version) throw new Error(`document ${doc.slug} has no versions to publish`);
  const slug = (await workspaceById(ctx.db, doc.workspace_id))?.slug ?? doc.workspace_id;
  const stamp = { title: doc.name, version: version.id, publishedAt: started.toISOString(), liveUrl: `${ctx.config.PUBLIC_URL}/w/${slug}/${doc.slug}` };
  return { producer: hubProducer(ctx, { document: doc, version, stamp, onWarning }), stamp, versionId: version.id, what: doc.name };
}

/** A bundle as a static site, at the address its publication names: one of a site's four acts. */
async function siteSource(ctx: AppContext, pub: PublicationRow, started: Date, onWarning: (m: string) => void, opts: PublishOptions): Promise<Source> {
  const bundle = pub.bundle_id ? await bundleById(ctx.db, pub.bundle_id) : undefined;
  if (!bundle) throw new Error(`bundle ${pub.bundle_id} not found`);
  if (!pub.site) throw new Error(`publication ${pub.id} names no site`);
  const site = pub.site;
  const stamp = { title: bundle.name, version: started.toISOString(), publishedAt: started.toISOString(), liveUrl: site.url };
  const act = opts.act ?? 'publish';
  const base = { stamp, versionId: null, what: bundle.name };
  const newest = (await manifestsOf(ctx.db, pub.id, 1))[0];
  const dark = newest?.act === 'dark';
  const keep = (b: SiteBuild | undefined, from: ManifestRow | undefined) => async (): Promise<void> => {
    if (!b && act !== 'dark') return;
    const id = await saveManifest(ctx.db, { orgId: pub.org_id, publicationId: pub.id, act, recipe: b?.recipe ?? null, files: b?.files ?? darkSite(bundle.name), from: from?.id ?? null, who: opts.who });
    ctx.log.info('site.manifest', { publicationId: pub.id, manifestId: id, act, from: from?.id ?? null });
  };
  if (act === 'dark') {
    return { ...base, producer: async () => siteArtifacts(darkSite(bundle.name), stamp), unchecked: true, after: keep(undefined, newest) };
  }
  if (act === 'publish') {
    if (dark) return { ...base, producer: async () => [], skip: 'the site is dark; back lights it again' };
    const last = await lastLit(ctx.db, pub.id);
    let built: SiteBuild | undefined;
    const producer = siteProducer(ctx, { bundle, site, stamp, onWarning, last: last?.recipe ?? undefined, built: (b) => void (built = b) });
    return { ...base, producer, after: async () => keep(built, last)() };
  }
  const from = act === 'pull' ? await lastLit(ctx.db, pub.id) : await backTo(ctx, pub.id, opts.manifest, dark);
  if (act === 'pull' && dark) return { ...base, producer: async () => [], skip: 'the site is dark; the hold keeps it off when back lights it' };
  if (!from?.recipe) return { ...base, producer: async () => [], skip: act === 'pull' ? 'the site was never sent; the hold keeps it off the first send' : 'there is no earlier send to go back to' };
  const recipe = await lessHeld(ctx, bundle, from.recipe, { theme: pub.theme ?? undefined, stamp, onWarning });
  const built: SiteBuild = { recipe, files: await buildRecipe(ctx, bundle.org_id, recipe) };
  return { ...base, producer: async () => siteArtifacts(built.files, stamp), unchecked: true, after: keep(built, from) };
}

/** The send back goes to: the one named, or the last lit one when the site is dark, or else the one before the last. */
async function backTo(ctx: AppContext, publicationId: string, named: string | undefined, dark: boolean): Promise<ManifestRow | undefined> {
  if (named) {
    const m = await manifestById(ctx.db, publicationId, named);
    if (!m) throw new Error(`send ${named} is not one of this site's`);
    if (!m.recipe) throw new Error(`send ${named} was dark; name a send that carried the site`);
    return m;
  }
  const lit = (await manifestsOf(ctx.db, publicationId, 50)).filter((m) => m.recipe);
  return dark ? lit[0] : lit[1];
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
