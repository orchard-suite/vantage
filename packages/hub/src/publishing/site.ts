/**
 * The hub's producer for a bundle published as a static site (VAN-3089).
 * The public holds that bundle and nothing else (bundleReader), so the one
 * rule of VAN-2012 decides what the site carries: each document the bundle
 * holds that the public may see, at the version its readers read now (a
 * held version's last passed one), with the pages it does not hold and
 * whatever is restricted or sensitive cut away. Each is drawn on the
 * render pool as the bundle the viewer reads, with no link back to the
 * hub, and a link to a document the site does not carry reads as text.
 */
import { buildSite, type SiteDocument, type SiteWorkspace } from '@vantage/export';
import { engineScript, siteScript } from '@vantage/render';
import type { Artifact, Producer, SiteOptions, Stamp } from '@vantage/publish';
import type { AppContext } from '../context.ts';
import { bundleReader, readerNarrowing, shownDocumentById } from '../access/narrowing.ts';
import { narrowFiles, narrowYaml } from '../access/narrow.ts';
import { passedVersion } from '../access/guard.ts';
import { documentsIn } from '../bundles/contents.ts';
import type { BundleRow } from '../bundles/repo.ts';
import { resourceInputs } from '../documents/assets.ts';
import { folderPaths, foldersOf } from '../documents/folders.ts';
import { versionById, type DocumentRow, type VersionRow } from '../documents/repo.ts';
import { freshnessDays, observedForDocument } from '../worker/artifacts.ts';
import { dayOf } from '../day.ts';
import { roadmapsFor } from './producer.ts';

export interface SiteProducerInput {
  readonly bundle: BundleRow;
  readonly site: SiteOptions;
  readonly stamp: Stamp;
  readonly onWarning: (message: string) => void;
}

interface Carried {
  readonly doc: DocumentRow;
  readonly version: VersionRow;
}

/** The documents the public reads through the bundle, each at the version they read. */
async function carried(ctx: AppContext, bundle: BundleRow): Promise<Carried[]> {
  const reader = bundleReader(bundle.id);
  const out: Carried[] = [];
  for (const held of await documentsIn(ctx.db, bundle.id)) {
    const doc = await shownDocumentById(ctx.db, reader, held.id);
    if (!doc?.head_version_id) continue;
    const versionId = await passedVersion(ctx.db, doc.id, doc.head_version_id);
    const version = versionId ? await versionById(ctx.db, versionId) : undefined;
    if (version) out.push({ doc, version });
  }
  return out;
}

export function siteProducer(ctx: AppContext, input: SiteProducerInput): Producer {
  return async ({ publication }) => {
    const { bundle, stamp } = input;
    const log = ctx.log.child({ publicationId: publication.id, bundleId: bundle.id });
    const reader = bundleReader(bundle.id);
    const docs = await carried(ctx, bundle);
    log.info('site.start', { documents: docs.length });
    const onSite = new Set(docs.map((c) => `${c.doc.workspace_id}/${c.doc.slug}`));
    const spaces = [...new Set(docs.map((c) => c.doc.workspace_id))];
    const workspaces = new Map((await ctx.db.query<{ id: string; slug: string; name: string }>('select id, slug, name from workspaces where id = any($1::text[])', [spaces])).map((w) => [w.id, w]));
    const folders = new Map<string, Map<string, string[]>>();
    for (const ws of spaces) folders.set(ws, folderPaths(await foldersOf(ctx.db, ws)));
    const folderOf = new Map((await ctx.db.query<{ id: string; folder_id: string | null }>('select id, folder_id from documents where id = any($1::text[])', [docs.map((c) => c.doc.id)])).map((r) => [r.id, r.folder_id]));

    const documents: SiteDocument[] = [];
    for (const { doc, version } of docs) {
      const ws = workspaces.get(doc.workspace_id)!;
      const narrowing = await readerNarrowing(ctx.db, reader, doc);
      const yaml = narrowYaml(narrowing, version.yaml);
      const whole = await resourceInputs(ctx, { orgId: version.org_id, workspaceId: doc.workspace_id, attachments: version.attachments, yaml: version.yaml, read: 'live', self: doc.slug });
      // A page names another document by its slug; one the site does not carry reads as text.
      const others = Object.fromEntries(Object.entries(whole.others ?? {}).filter(([slug]) => onSite.has(`${doc.workspace_id}/${slug}`)));
      const { readers: _readers, others: _all, ...rest } = whole;
      const resources = { ...rest, files: narrowFiles(narrowing, whole.files), ...(Object.keys(others).length ? { others } : {}) };
      const warn = (m: string): void => input.onWarning(`${ws.slug}/${doc.slug}: ${m}`);
      const out = await ctx.render.run('produce', {
        yaml,
        imports: version.imports,
        observed: (await observedForDocument(ctx, doc, version)).model,
        resources,
        thresholdDays: await freshnessDays(ctx, doc.workspace_id),
        slug: doc.slug,
        formats: ['site'],
        views: undefined,
        theme: publication.theme,
        titleBlock: false,
        stamp: { ...stamp, title: doc.name, version: version.id },
        publishedOn: dayOf(stamp.publishedAt),
        refreshUrl: '',
        stored: {},
        roadmaps: await roadmapsFor(ctx, yaml, undefined, warn),
      });
      for (const w of out.warnings) warn(w);
      // A document that did not draw still gets its page, with the error, so the render check holds the site.
      type Drawn = SiteDocument['bundle'] & { readonly description?: string };
      const failed: Drawn | undefined = out.error || !out.files[0] ? { title: doc.name, views: [], diagnostics: [{ severity: 'error', message: `did not draw: ${out.error ?? 'nothing was drawn'}` }] } : undefined;
      const drawn: Drawn = failed ?? (JSON.parse(new TextDecoder().decode(out.files[0]!.bytes)) as Drawn);
      const folderId = folderOf.get(doc.id);
      documents.push({ workspace: ws.slug, slug: doc.slug, title: doc.name, description: drawn.description, folder: folderId ? (folders.get(doc.workspace_id)!.get(folderId) ?? []) : [], bundle: drawn });
    }

    const siteWorkspaces: SiteWorkspace[] = [...workspaces.values()].map((w) => ({ slug: w.slug, name: w.name }));
    const files = buildSite({ name: bundle.name, description: bundle.description || undefined, url: input.site.url, workspaces: siteWorkspaces, documents, viewer: siteScript(), engine: engineScript(), telemetry: input.site.telemetry });
    log.info('site.end', { documents: documents.length, files: files.length, bytes: files.reduce((n, f) => n + f.bytes.byteLength, 0) });
    return files.map((f): Artifact => ({ kind: 'site', filename: f.path, contentType: f.contentType, bytes: f.bytes as Uint8Array<ArrayBuffer>, stamp }));
  };
}
