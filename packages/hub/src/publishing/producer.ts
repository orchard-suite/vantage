/**
 * The hub's producer for @vantage/publish: artifacts for the document's
 * head version. Stored SVG and PNG are reused when the publication wants
 * no title block; otherwise, and for anything not stored (PDF, draw.io,
 * VSDX, a view rendered since), the version is drawn on the render pool.
 * Every artifact carries the stamp; the HTML also carries the refresh URL
 * so a copy asks the hub for a newer version when it opens.
 */
import { NO_ONE, readerNarrowing } from '../access/narrowing.ts';
import { narrowFiles, narrowYaml } from '../access/narrow.ts';
import type { Artifact, Producer, Stamp } from '@vantage/publish';
import type { AppContext } from '../context.ts';
import type { DocumentRow, VersionRow } from '../documents/repo.ts';
import { resourceInputs } from '../documents/assets.ts';
import { bundleUrl, freshnessDays, observedForDocument } from '../worker/artifacts.ts';
import { storedArtifact } from '../documents/derived.ts';
import { dayOf } from '../day.ts';
import type { Principal } from '../auth/principal.ts';
import { loadModelFromText, type ResolvedRoadmapView } from '@vantage/model';
import type { RoadmapData } from '@vantage/layout';
import { queryRoadmap, roadmapOf } from '../tracking/roadmap-view.ts';
import { keysIn, termKeysIn, type KeyLink } from '@vantage/model';
import { linksFor } from '../text/links.ts';

export interface ProducerInput {
  readonly document: DocumentRow;
  readonly version: VersionRow;
  readonly stamp: Stamp;
  readonly onWarning: (message: string) => void;
  /** Who the copy is for: a roadmap view draws the items this reader may see (VAN-3036). A publication run has no reader, so its roadmaps are left out. */
  readonly reader?: Principal | undefined;
}

/** Each roadmap view's items as the reader may see them, read here because the render pool reaches no database. */
export async function roadmapsFor(ctx: AppContext, yaml: string, reader: Principal | undefined, warn: (m: string) => void): Promise<Record<string, RoadmapData>> {
  const views = (loadModelFromText(yaml).model?.views ?? []).filter((v): v is ResolvedRoadmapView => v.kind === 'roadmap');
  if (!views.length) return {};
  if (!reader) {
    warn(`roadmap ${views.map((v) => v.id).join(', ')} left out: a roadmap draws the items of the person who reads it, and a publication has no reader`);
    return {};
  }
  const out: Record<string, RoadmapData> = {};
  for (const v of views) out[v.id] = v.of ? await roadmapOf(ctx, reader, v.of, { ...(v.toward ? { toward: v.toward } : {}), ...(v.query ? { query: v.query } : {}) }) : await queryRoadmap(ctx, reader, v.query ?? '', { toward: v.toward, title: v.title });
  return out;
}

/**
 * Where each key the version's words name opens, as absolute URLs a copy
 * carries off the hub (VAN-0005): for the reader a one-off export is made
 * for, and for a publication, which has none, whatever the organization
 * holds, since the hub still asks each reader who follows a link to sign in.
 */
async function copyLinks(ctx: AppContext, version: VersionRow, files: Readonly<Record<string, Uint8Array>>, reader: Principal | undefined, workspaceId: string): Promise<Record<string, KeyLink>> {
  const text = new TextDecoder();
  const words = [version.yaml, ...Object.entries(files).filter(([path]) => /\.md$/i.test(path)).map(([, bytes]) => text.decode(bytes))];
  const links = await linksFor(ctx, reader ?? { orgId: version.org_id, copy: true }, [...keysIn(...words), ...termKeysIn(...words)], undefined, workspaceId);
  // A copy leaves the hub, so it carries where each thing opens and nothing it is called.
  return Object.fromEntries([...links].map(([k, l]) => [k, { url: l.url }]));
}

export function hubProducer(ctx: AppContext, input: ProducerInput): Producer {
  return async ({ publication }) => {
    const { document, version, stamp } = input;
    const log = ctx.log.child({ publicationId: publication.id, documentId: document.id, versionId: version.id });
    const observed = await observedForDocument(ctx, document, version);
    // A copy leaves the hub, where no restriction names its readers: what is restricted stays home (VAN-2012).
    const narrowing = await readerNarrowing(ctx.db, NO_ONE, document);
    const yaml = narrowYaml(narrowing, version.yaml);
    const whole = await resourceInputs(ctx, { orgId: version.org_id, workspaceId: document.workspace_id, attachments: version.attachments, yaml: version.yaml, read: 'live' });
    const resources = narrowing ? { ...whole, files: narrowFiles(narrowing, whole.files) } : whole;
    const thresholdDays = await freshnessDays(ctx, document.workspace_id);
    const stored: Record<string, Uint8Array> = {};
    if (!publication.titleBlock && !narrowing) {
      for (const format of publication.formats) {
        if (format !== 'svg' && format !== 'png') continue;
        for (const viewId of publication.views ?? []) {
          // A PNG's SVG comes along, so the export can say when the PNG was drawn smaller.
          for (const kind of format === 'png' ? (['svg', 'png'] as const) : ([format] as const)) {
            if (stored[`${viewId}.${kind}`]) continue;
            const a = await storedArtifact(ctx, version, viewId, kind);
            if (a) stored[`${viewId}.${kind}`] = a.bytes;
          }
        }
      }
    }
    const roadmaps = await roadmapsFor(ctx, yaml, input.reader, input.onWarning);
    const keys = await copyLinks(ctx, version, resources.files, input.reader, document.workspace_id);
    log.info('produce.start', { formats: publication.formats, views: publication.views ?? [], titleBlock: Boolean(publication.titleBlock), theme: publication.theme ?? null, stored: Object.keys(stored).length });
    const out = await ctx.render.run('produce', {
      yaml,
      imports: version.imports,
      observed: observed.model,
      resources: { ...resources, keys },
      thresholdDays,
      slug: document.slug,
      formats: publication.formats,
      views: publication.views,
      theme: publication.theme,
      titleBlock: Boolean(publication.titleBlock),
      stamp,
      publishedOn: dayOf(stamp.publishedAt),
      refreshUrl: bundleUrl(ctx, document.id),
      stored,
      roadmaps,
    });
    for (const w of out.warnings) input.onWarning(w);
    if (out.error) throw new Error(out.error);
    const artifacts: Artifact[] = out.files.map((f) => ({ kind: f.kind, ...(f.viewId !== undefined ? { viewId: f.viewId } : {}), filename: f.filename, contentType: f.contentType, bytes: new Uint8Array(f.bytes), stamp }));
    log.info('produce.end', { artifacts: artifacts.length, reused: out.reused, rendered: out.rendered, bytes: artifacts.reduce((a, x) => a + x.bytes.byteLength, 0) });
    return artifacts;
  };
}
