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
import { CONTENT_TYPES, filenameFor, type Artifact, type Producer, type Stamp } from '@vantage/publish';
import type { AppContext } from '../context.ts';
import type { DocumentRow, VersionRow } from '../documents/repo.ts';
import { resourceInputs } from '../documents/assets.ts';
import { bundleUrl, freshnessDays, observedForDocument } from '../worker/artifacts.ts';
import { loadStored, type ImportMap } from '../documents/model.ts';
import { NO_PRINTER, wordsFile } from './words.ts';
import { storedArtifact } from '../documents/derived.ts';
import { dayOf } from '../day.ts';
import type { Principal } from '../auth/principal.ts';
import { LIVE_VIEW_KINDS, OWN_KIND, isLiveView, loadModelFromText, type ResolvedGoalsView, type ResolvedRoadmapView } from '@vantage/model';
import type { GoalTreeData, RoadmapData, ScheduleData } from '@vantage/layout';
import type { LiveItems } from '@vantage/mcp';
import { queryRoadmap, roadmapOf } from '../tracking/roadmap-view.ts';
import { scheduleOf } from '../tracking/schedule.ts';
import { kindPlace } from '../tracking/scope-map.ts';
import { kindNamed, kindOfDocument } from '../tracking/kinds.ts';
import { goalTreeFor } from '../tracking/goals-tree.ts';
import { keysIn, termKeysIn, type KeyLink } from '@vantage/model';
import { linksFor } from '../text/links.ts';

export interface ProducerInput {
  readonly document: DocumentRow;
  readonly version: VersionRow;
  readonly stamp: Stamp;
  readonly onWarning: (message: string) => void;
  /** Who the copy is for: a roadmap or a goals view draws what this reader may see (VAN-3036, VAN-5054). A publication run has no reader, so those views are left out. */
  readonly reader?: Principal | undefined;
  /** One slide of the deck a one-off export names, by its id or number. */
  readonly slide?: string | undefined;
}

/** What each roadmap and goals view draws, as the reader may see it, read here because the render pool reaches no database. */
export async function liveFor(ctx: AppContext, yaml: string, reader: Principal | undefined, warn: (m: string) => void, documentId?: string): Promise<LiveItems> {
  const views = (loadModelFromText(yaml).model?.views ?? []).filter((v): v is ResolvedRoadmapView | ResolvedGoalsView => isLiveView(v.kind));
  if (!views.length) return {};
  if (!reader) {
    for (const kind of LIVE_VIEW_KINDS) {
      const ids = views.filter((v) => v.kind === kind).map((v) => v.id);
      if (ids.length) warn(`${kind} ${ids.join(', ')} left out: a ${kind} view draws what the person who reads it may see, and a publication has no reader`);
    }
    return {};
  }
  const roadmaps: Record<string, RoadmapData> = {};
  const schedules: Record<string, ScheduleData> = {};
  const goals: Record<string, GoalTreeData> = {};
  // A roadmap of the document's own kind names it with a dot: the kind this document defines.
  const own = documentId && views.some((v) => v.kind === 'roadmap' && v.of === OWN_KIND) ? (await kindOfDocument(ctx.dbRead, documentId))?.address : undefined;
  for (const view of views) {
    const v = view.kind === 'roadmap' && view.of === OWN_KIND ? (own ? { ...view, of: own } : undefined) : view;
    if (!v) {
      warn(`roadmap ${view.id} left out: it draws the kind this document defines, and the hub holds no kind of it`);
      continue;
    }
    if (v.kind === 'goals') {
      goals[v.id] = (await goalTreeFor(ctx, reader, { cut: v.cut, year: v.year })).data;
      continue;
    }
    roadmaps[v.id] = v.of ? await roadmapOf(ctx, reader, v.of, { ...(v.toward ? { toward: v.toward } : {}), ...(v.query ? { query: v.query } : {}), ...(v.lanes ? { lanes: v.lanes } : {}) }) : await queryRoadmap(ctx, reader, v.query ?? '', { toward: v.toward, title: v.title, lanes: v.lanes });
    // The Schedule and Ranked draw the builders of the kind's program (VAN-3166); a view of a query across kinds draws its timeline.
    const kind = v.of && (v.look === 'schedule' || v.look === 'ranked') ? await kindNamed(ctx.dbRead, reader.orgId, v.of) : undefined;
    if (kind) schedules[v.id] = await scheduleOf(ctx, reader, [await kindPlace(ctx, reader, kind)], { person: false });
  }
  return { roadmaps, schedules, goals };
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

/** What a copy of a version is drawn from, once what is restricted is left out: a copy leaves the hub, where no restriction names its readers (VAN-2012). */
export async function copyInputs(ctx: AppContext, input: Pick<ProducerInput, 'document' | 'version' | 'reader'>) {
  const { document, version } = input;
  const observed = await observedForDocument(ctx, document, version);
  const narrowing = await readerNarrowing(ctx.db, NO_ONE, document);
  const yaml = narrowYaml(narrowing, version.yaml);
  const whole = await resourceInputs(ctx, { orgId: version.org_id, workspaceId: document.workspace_id, attachments: version.attachments, yaml: version.yaml, read: 'live' });
  const resources = narrowing ? { ...whole, files: narrowFiles(narrowing, whole.files) } : whole;
  const keys = await copyLinks(ctx, version, resources.files, input.reader, document.workspace_id);
  return { yaml, imports: version.imports, observed: observed.model, resources: { ...resources, keys }, thresholdDays: await freshnessDays(ctx, document.workspace_id), narrowed: narrowing !== undefined };
}

/** The pages of words chosen, by their views, when nothing else is; none when a picture or a deck is among them. */
function pagesAlone(d: { readonly yaml: string; readonly imports: ImportMap }, views: readonly string[] | undefined): readonly string[] {
  const chosen = (loadStored(d.yaml, d.imports).model?.views ?? []).filter((v) => !views?.length || views.includes(v.id));
  return chosen.every((v) => v.kind === 'doc') ? chosen.map((v) => v.id) : [];
}

export function hubProducer(ctx: AppContext, input: ProducerInput): Producer {
  return async ({ publication }) => {
    const { document, version, stamp } = input;
    const log = ctx.log.child({ publicationId: publication.id, documentId: document.id, versionId: version.id });
    const { narrowed, ...drawn } = await copyInputs(ctx, input);
    const stored: Record<string, Uint8Array> = {};
    if (!publication.titleBlock && !narrowed) {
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
    // Pages of words, when no picture is chosen beside them, are a PDF of their own.
    const pages = publication.formats.includes('pdf') ? pagesAlone(drawn, publication.views) : [];
    const words: Artifact[] = [];
    if (pages.length && !ctx.config.SLIDE_RENDERER_URL) input.onWarning(`pdf skipped: ${NO_PRINTER}`);
    else if (pages.length) {
      const bytes = await wordsFile(ctx, { ...drawn, views: pages }, 'pdf');
      if (bytes) words.push({ kind: 'pdf', filename: filenameFor(document.slug, undefined, 'pdf'), contentType: CONTENT_TYPES.pdf, bytes: new Uint8Array(bytes), stamp });
    }
    const formats = pages.length ? publication.formats.filter((f) => f !== 'pdf') : publication.formats;
    if (!formats.length) return words;
    const live = await liveFor(ctx, drawn.yaml, input.reader, input.onWarning, document.id);
    log.info('produce.start', { formats, views: publication.views ?? [], titleBlock: Boolean(publication.titleBlock), theme: publication.theme ?? null, stored: Object.keys(stored).length });
    const out = await ctx.render.run('produce', {
      ...drawn,
      slug: document.slug,
      formats,
      views: publication.views,
      slide: input.slide,
      theme: publication.theme,
      titleBlock: Boolean(publication.titleBlock),
      stamp,
      publishedOn: dayOf(stamp.publishedAt),
      refreshUrl: bundleUrl(ctx, document.id),
      stored,
      live,
    });
    for (const w of out.warnings) input.onWarning(w);
    if (out.error) throw new Error(out.error);
    const artifacts: Artifact[] = out.files.map((f) => ({ kind: f.kind, ...(f.viewId !== undefined ? { viewId: f.viewId } : {}), filename: f.filename, contentType: f.contentType, bytes: new Uint8Array(f.bytes), stamp }));
    log.info('produce.end', { artifacts: artifacts.length, reused: out.reused, rendered: out.rendered, bytes: artifacts.reduce((a, x) => a + x.bytes.byteLength, 0) });
    return [...words, ...artifacts];
  };
}
