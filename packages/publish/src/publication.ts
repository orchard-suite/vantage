/**
 * A publication: which document, which views, which formats, where, when;
 * or which bundle, as a static site (VAN-3089). `runPublication` renders
 * through a caller-supplied producer (the hub's artifact store, or the
 * CLI's renderer) and hands the result to the target. A site passes its
 * checks first, and ships nothing when one finds anything.
 */
import { z } from 'zod';
import { runChecks, type Check } from './check.ts';
import { SITE_CHECKS } from './checks/index.ts';
import type { Artifact, ArtifactKind, PublishResult, Stamp, TargetContext, TargetRegistry } from './target.ts';

export const TriggerSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('on-save') }).strict(),
  z.object({ kind: z.literal('schedule'), cron: z.string().min(1).describe('Five-field cron expression, hub time zone') }).strict(),
  z.object({ kind: z.literal('manual') }).strict(),
]);

/** A browser telemetry service a site sends page views, errors, and searches that found nothing (VAN-3127) to, by its public connection value (VAN-3089). */
export const SiteTelemetrySchema = z.discriminatedUnion('service', [
  z.object({ service: z.literal('app-insights'), connection: z.string().min(1).describe('The Application Insights connection string; it is public in every page that sends to it') }).strict(),
]);

export type SiteTelemetry = z.output<typeof SiteTelemetrySchema>;

/** A bundle's site: where it is served, which its sitemap names its pages by, and its browser telemetry, if any. */
export const SiteOptionsSchema = z
  .object({
    url: z.string().url().describe('Where the site is served, such as https://docs.example.com'),
    telemetry: SiteTelemetrySchema.optional().describe('With none, the site sends nothing'),
    paths: z
      .record(z.string().min(1), z.string().regex(/^([a-z0-9][a-z0-9-]*)?$/))
      .optional()
      .refine((p) => !p || new Set(Object.values(p)).size === Object.keys(p).length, 'two workspaces share a path')
      .describe('Where each workspace sits on the site, by its slug: "" makes it the front page; one not named sits under its slug'),
  })
  .strict();

export type SiteOptions = z.output<typeof SiteOptionsSchema>;

export const DOCUMENT_FORMATS = ['html', 'png', 'svg', 'pdf', 'drawio', 'vsdx', 'pptx'] as const;

export const PublicationSchema = z
  .object({
    id: z.string().min(1),
    document: z.string().min(1).optional().describe('Document id or path; or a bundle'),
    bundle: z.string().min(1).optional().describe('Bundle id or slug, published as a static site (format site)'),
    views: z.array(z.string()).optional().describe('View ids; omit for every view'),
    formats: z.array(z.enum([...DOCUMENT_FORMATS, 'site'])).min(1),
    site: SiteOptionsSchema.optional().describe('With a bundle: where its site is served, and its telemetry'),
    target: z.string().min(1).describe('Target id'),
    config: z.record(z.string(), z.unknown()).describe('Target configuration; secrets by reference'),
    trigger: TriggerSchema.default({ kind: 'manual' }),
    audience: z.enum(['org', 'public', 'external']).default('org').describe('Who the destination serves; recorded for the audit log'),
    theme: z.enum(['light', 'dark', 'print', 'colorblind']).optional(),
    titleBlock: z.boolean().default(true),
  })
  .strict()
  .superRefine((p, issue) => {
    // A publication sends one document in its formats, or one bundle as a site.
    if ((p.document === undefined) === (p.bundle === undefined)) issue.addIssue({ code: 'custom', path: ['document'], message: 'a publication names a document or a bundle, not both' });
    if (p.bundle !== undefined && (p.formats.length !== 1 || p.formats[0] !== 'site')) issue.addIssue({ code: 'custom', path: ['formats'], message: 'a bundle publishes in the format site alone' });
    if (p.document !== undefined && p.formats.includes('site')) issue.addIssue({ code: 'custom', path: ['formats'], message: 'the format site publishes a bundle' });
    if (p.bundle !== undefined && p.audience !== 'public') issue.addIssue({ code: 'custom', path: ['audience'], message: 'a site is for the public: set audience public' });
    if ((p.site === undefined) !== (p.bundle === undefined)) issue.addIssue({ code: 'custom', path: ['site'], message: 'a bundle publishes with its site, and only a bundle has one' });
  });

export type Publication = z.output<typeof PublicationSchema>;

export interface ProduceRequest {
  readonly publication: Publication;
  readonly stamp: Stamp;
}

/** Produces the artifacts for a publication: the hub reads its store, the CLI renders. */
export type Producer = (req: ProduceRequest) => Promise<readonly Artifact[]>;

export const CONTENT_TYPES: Record<ArtifactKind, string> = {
  html: 'text/html; charset=utf-8',
  png: 'image/png',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  drawio: 'application/xml',
  vsdx: 'application/vnd.ms-visio.drawing.main+xml',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  bundle: 'application/json',
  site: 'application/octet-stream',
};

export function filenameFor(docSlug: string, viewId: string | undefined, kind: ArtifactKind): string {
  return viewId ? `${docSlug}.${viewId}.${kind}` : `${docSlug}.${kind}`;
}

/** What a run needs beyond its target's: a site's own checks, and the hub it must not name. */
export interface RunContext extends Omit<TargetContext, 'config'> {
  /** Checks a site passes besides the built-in ones (SITE_CHECKS). */
  readonly checks?: readonly Check[];
  readonly hub?: string;
  /** Sends without the checks: a steward's pull, dark, or back, which sends only what passed before, less what is held. */
  readonly unchecked?: boolean;
}

export async function runPublication(
  pub: Publication,
  stamp: Stamp,
  produce: Producer,
  registry: TargetRegistry,
  ctx: RunContext,
): Promise<PublishResult> {
  const target = registry.get(pub.target);
  if (!target) throw new Error(`unknown target ${pub.target}; known: ${registry.list().map((t) => t.id).join(', ')}`);
  const config = target.configSchema.parse(pub.config);
  ctx.log.info('publication start', { id: pub.id, document: pub.document, target: pub.target, formats: pub.formats, trigger: pub.trigger.kind, audience: pub.audience });
  const artifacts = await produce({ publication: pub, stamp });
  ctx.log.info('artifacts produced', { id: pub.id, count: artifacts.length, bytes: artifacts.reduce((a, x) => a + x.bytes.byteLength, 0) });
  if (pub.site && !ctx.unchecked) await runChecks([...SITE_CHECKS, ...(ctx.checks ?? [])], artifacts, { site: pub.site.url, hub: ctx.hub, log: ctx.log });
  if (ctx.unchecked) ctx.log.info('publication unchecked', { id: pub.id });
  const { checks: _checks, hub: _hub, unchecked: _unchecked, ...targetCtx } = ctx;
  const result = await target.publish({ ...targetCtx, config }, artifacts);
  ctx.log.info('publication end', { id: pub.id, written: result.written.length, skipped: result.skipped.length });
  return result;
}
