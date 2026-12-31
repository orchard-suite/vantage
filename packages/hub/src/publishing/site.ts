/**
 * The hub's producer for a bundle published as a static site (VAN-3089).
 * The public holds that bundle and nothing else (bundleReader), so the one
 * rule of VAN-2012 decides what the site carries: each document the bundle
 * holds that the public may see, at the version its readers read now (a
 * held version's last passed one), with the pages it does not hold and
 * whatever is restricted or sensitive cut away, less what a steward pulled
 * (site-holds.ts). Each is drawn on the render pool as the bundle the
 * viewer reads, with no link back to the hub, and a link to a document
 * the site does not carry reads as text.
 *
 * A send keeps its recipe (site-manifest.ts): a document whose inputs are
 * the ones the last send drew from is not drawn again, and an earlier
 * recipe builds the same files again for a pull or a back.
 */
import { buildSite, type SiteDocument, type SiteFile, type SiteWorkspace } from '@vantage/export';
import { engineScript, siteScript, tokenCss, VIEWPORT } from '@vantage/render';
import type { Artifact, Producer, Publication, SiteOptions, Stamp } from '@vantage/publish';
import type { AppContext } from '../context.ts';
import { bundleReader, readerNarrowing, shownDocumentById, type Reader } from '../access/narrowing.ts';
import { narrowFiles, narrowYaml, type Narrowing } from '../access/narrow.ts';
import { passedVersion } from '../access/guard.ts';
import { documentsIn } from '../bundles/contents.ts';
import type { BundleRow } from '../bundles/repo.ts';
import { resourceInputs } from '../documents/assets.ts';
import { folderPaths, foldersOf } from '../documents/folders.ts';
import { documentById, versionById, type DocumentRow, type VersionRow } from '../documents/repo.ts';
import { freshnessDays, observedForDocument } from '../worker/artifacts.ts';
import { dayOf } from '../day.ts';
import { HUB_VERSION } from '../version.ts';
import { liveFor } from './producer.ts';
import { heldOf, holdsOf } from './site-holds.ts';
import { keepText, keptText, sha256, type ManifestDoc, type SiteRecipe } from './site-manifest.ts';

/** What one send built: its recipe, and the files the host serves. */
export interface SiteBuild {
  readonly recipe: SiteRecipe;
  readonly files: readonly SiteFile[];
}

export interface SiteProducerInput {
  readonly bundle: BundleRow;
  readonly site: SiteOptions;
  readonly stamp: Stamp;
  readonly onWarning: (message: string) => void;
  /** The recipe of the last send, whose drawings stand while their inputs do. */
  readonly last?: SiteRecipe | undefined;
  /** Told what the send built, before it is sent. */
  readonly built: (b: SiteBuild) => void;
}

type Drawn = SiteDocument['bundle'] & { readonly description?: string };

interface Draw {
  readonly ctx: AppContext;
  readonly bundle: BundleRow;
  readonly reader: Reader;
  /** `<workspace id>/<slug>` of each document the site carries. */
  readonly onSite: ReadonlySet<string>;
  readonly theme: Publication['theme'];
  readonly stamp: Stamp;
  readonly warn: (m: string) => void;
}

/** The documents the public reads through the bundle, each at the version they read. */
async function carried(ctx: AppContext, bundle: BundleRow): Promise<{ doc: DocumentRow; version: VersionRow }[]> {
  const reader = bundleReader(bundle.id);
  const out: { doc: DocumentRow; version: VersionRow }[] = [];
  for (const held of await documentsIn(ctx.db, bundle.id)) {
    const doc = await shownDocumentById(ctx.db, reader, held.id);
    if (!doc?.head_version_id) continue;
    const versionId = await passedVersion(ctx.db, doc.id, doc.head_version_id);
    const version = versionId ? await versionById(ctx.db, versionId) : undefined;
    if (version) out.push({ doc, version });
  }
  return out;
}

/** A key for what a drawing is drawn from: the same inputs draw the same page. Bytes count by their hash. */
function inputKey(input: unknown): string {
  return sha256(`${HUB_VERSION}\n${JSON.stringify(input, (_k, v: unknown) => (v instanceof Uint8Array ? sha256(v) : v))}`);
}

/** One document as the site carries it: drawn again only when what it is drawn from changed since the last send. */
async function drawOne(d: Draw, doc: DocumentRow, version: VersionRow, cut: readonly string[], place: { readonly workspace: string; readonly folder: readonly string[] }, last: ManifestDoc | undefined): Promise<ManifestDoc> {
  const { ctx, reader } = d;
  const warn = (m: string): void => d.warn(`${place.workspace}/${doc.slug}: ${m}`);
  const narrowed = await readerNarrowing(ctx.db, reader, doc);
  const narrowing: Narrowing | undefined = cut.length ? { pages: new Set([...(narrowed?.pages ?? []), ...cut]), sections: narrowed?.sections ?? new Map(), withheld: narrowed?.withheld ?? new Map() } : narrowed;
  const yaml = narrowYaml(narrowing, version.yaml);
  const whole = await resourceInputs(ctx, { orgId: version.org_id, workspaceId: doc.workspace_id, attachments: version.attachments, yaml: version.yaml, read: 'live', self: doc.slug });
  // A page names another document by its slug; one the site does not carry reads as text.
  const others = Object.fromEntries(Object.entries(whole.others ?? {}).filter(([slug]) => d.onSite.has(`${doc.workspace_id}/${slug}`)));
  const paths = whole.paths && Object.fromEntries(Object.entries(whole.paths).map(([file, links]) => [file, Object.fromEntries(Object.entries(links).map(([path, to]) => [path, to && d.onSite.has(`${doc.workspace_id}/${to.document}`) ? to : null]))]));
  const { readers: _readers, others: _all, ...rest } = whole;
  const resources = { ...rest, ...(paths ? { paths } : {}), files: narrowFiles(narrowing, whole.files), ...(Object.keys(others).length ? { others } : {}) };
  const input = {
    yaml,
    imports: version.imports,
    observed: (await observedForDocument(ctx, doc, version)).model,
    resources,
    thresholdDays: await freshnessDays(ctx, doc.workspace_id),
    slug: doc.slug,
    formats: ['site' as const],
    views: undefined,
    theme: d.theme,
    titleBlock: false,
    refreshUrl: '',
    stored: {},
    live: await liveFor(ctx, yaml, undefined, warn),
  };
  const key = inputKey({ input, title: doc.name, version: version.id });
  const base = { documentId: doc.id, workspaceId: doc.workspace_id, workspace: place.workspace, slug: doc.slug, title: doc.name, folder: place.folder, versionId: version.id, cut: [...cut].sort() };
  if (last?.key === key && (await keptText(ctx, d.bundle.org_id, last.drawn)) !== undefined) return { ...base, description: last.description, key, drawn: last.drawn };
  const out = await ctx.render.run('produce', { ...input, stamp: { ...d.stamp, title: doc.name, version: version.id }, publishedOn: dayOf(d.stamp.publishedAt) });
  for (const w of out.warnings) warn(w);
  // A document that did not draw still gets its page, with the error, so the render check holds the site; it is drawn again next time.
  const failed = Boolean(out.error) || !out.files[0];
  const drawn: Drawn = failed ? { title: doc.name, views: [], diagnostics: [{ severity: 'error', message: `did not draw: ${out.error ?? 'nothing was drawn'}` }] } : (JSON.parse(new TextDecoder().decode(out.files[0]!.bytes)) as Drawn);
  const hash = await keepText(ctx, d.bundle.org_id, JSON.stringify(drawn), 'application/json');
  return { ...base, description: drawn.description, key: failed ? '' : key, drawn: hash };
}

/** The files a recipe builds; the same recipe builds the same files. */
export async function buildRecipe(ctx: AppContext, orgId: string, recipe: SiteRecipe): Promise<SiteFile[]> {
  const text = async (hash: string, what: string): Promise<string> => {
    const t = await keptText(ctx, orgId, hash);
    if (t === undefined) throw new Error(`the blob store no longer holds ${what} (${hash})`);
    return t;
  };
  const documents: SiteDocument[] = [];
  for (const d of recipe.documents) documents.push({ workspace: d.workspace, slug: d.slug, title: d.title, description: d.description, folder: d.folder, bundle: JSON.parse(await text(d.drawn, `the drawing of ${d.workspace}/${d.slug}`)) as Drawn });
  return buildSite({ name: recipe.name, description: recipe.description, url: recipe.url, workspaces: recipe.workspaces, documents, viewer: await text(recipe.viewer, 'the viewer'), engine: await text(recipe.engine, 'the engine'), telemetry: recipe.telemetry });
}

export const siteArtifacts = (files: readonly SiteFile[], stamp: Stamp): Artifact[] => files.map((f): Artifact => ({ kind: 'site', filename: f.path, contentType: f.contentType, bytes: f.bytes as Uint8Array<ArrayBuffer>, stamp }));

export function siteProducer(ctx: AppContext, input: SiteProducerInput): Producer {
  return async ({ publication }) => {
    const { bundle, stamp } = input;
    const log = ctx.log.child({ publicationId: publication.id, bundleId: bundle.id });
    const holds = await holdsOf(ctx.db, bundle.id);
    const docs = (await carried(ctx, bundle)).flatMap((c) => {
      const held = heldOf(holds, c.doc);
      return held === 'out' ? [] : [{ ...c, cut: held }];
    });
    log.info('site.start', { documents: docs.length, holds: holds.length });
    const spaces = [...new Set(docs.map((c) => c.doc.workspace_id))];
    const workspaces = new Map((await ctx.db.query<{ id: string; slug: string; name: string }>('select id, slug, name from workspaces where id = any($1::text[])', [spaces])).map((w) => [w.id, w]));
    const folders = new Map<string, Map<string, string[]>>();
    for (const ws of spaces) folders.set(ws, folderPaths(await foldersOf(ctx.db, ws)));
    const folderOf = new Map((await ctx.db.query<{ id: string; folder_id: string | null }>('select id, folder_id from documents where id = any($1::text[])', [docs.map((c) => c.doc.id)])).map((r) => [r.id, r.folder_id]));
    const last = new Map((input.last?.documents ?? []).map((d) => [d.documentId, d]));
    const draw: Draw = { ctx, bundle, reader: bundleReader(bundle.id), onSite: new Set(docs.map((c) => `${c.doc.workspace_id}/${c.doc.slug}`)), theme: publication.theme, stamp, warn: input.onWarning };

    const documents: ManifestDoc[] = [];
    for (const { doc, version, cut } of docs) {
      const folderId = folderOf.get(doc.id);
      const place = { workspace: workspaces.get(doc.workspace_id)!.slug, folder: folderId ? (folders.get(doc.workspace_id)!.get(folderId) ?? []) : [] };
      documents.push(await drawOne(draw, doc, version, cut, place, last.get(doc.id)));
    }
    const redrawn = documents.filter((d) => d.drawn !== last.get(d.documentId)?.drawn).length;
    const siteWorkspaces: SiteWorkspace[] = [...workspaces.values()].map((w) => ({ slug: w.slug, name: w.name, ...(input.site.paths?.[w.slug] !== undefined ? { path: input.site.paths[w.slug] } : {}) }));
    const recipe: SiteRecipe = { name: bundle.name, description: bundle.description || undefined, url: input.site.url, telemetry: input.site.telemetry, workspaces: siteWorkspaces, viewer: await keepText(ctx, bundle.org_id, siteScript(), 'text/javascript'), engine: await keepText(ctx, bundle.org_id, engineScript(), 'text/javascript'), documents };
    const files = await buildRecipe(ctx, bundle.org_id, recipe);
    input.built({ recipe, files });
    log.info('site.end', { documents: documents.length, redrawn, files: files.length, bytes: files.reduce((n, f) => n + f.bytes.byteLength, 0) });
    return siteArtifacts(files, stamp);
  };
}

/**
 * An earlier recipe, less what is held now: a document or a workspace held
 * is gone, and a document with a page held is drawn again at the version
 * that recipe carried, without that page. Nothing else is drawn again.
 */
export async function lessHeld(ctx: AppContext, bundle: BundleRow, from: SiteRecipe, opts: { readonly theme: Publication['theme']; readonly stamp: Stamp; readonly onWarning: (m: string) => void }): Promise<SiteRecipe> {
  const holds = await holdsOf(ctx.db, bundle.id);
  const kept = from.documents.flatMap((d) => {
    const held = heldOf(holds, { id: d.documentId, workspace_id: d.workspaceId });
    return held === 'out' ? [] : [{ d, pages: held }];
  });
  const draw: Draw = { ctx, bundle, reader: bundleReader(bundle.id), onSite: new Set(kept.map((x) => `${x.d.workspaceId}/${x.d.slug}`)), theme: opts.theme, stamp: opts.stamp, warn: opts.onWarning };
  const documents: ManifestDoc[] = [];
  for (const { d, pages } of kept) {
    if (pages.every((p) => d.cut.includes(p))) {
      documents.push(d);
      continue;
    }
    const doc = await documentById(ctx.db, d.documentId);
    const version = await versionById(ctx.db, d.versionId);
    if (!doc || !version) continue;
    documents.push(await drawOne(draw, doc, version, [...new Set([...d.cut, ...pages])], { workspace: d.workspace, folder: d.folder }, undefined));
  }
  const spaces = new Set(documents.map((d) => d.workspace));
  return { ...from, workspaces: from.workspaces.filter((w) => spaces.has(w.slug)), documents };
}

/** The one page a dark site shows at every address. */
export function darkSite(name: string): SiteFile[] {
  const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8">${VIEWPORT}<meta name="robots" content="noindex"><title>${esc(name)} is down</title><style>${tokenCss('system')}body{margin:0;font:16px/1.55 var(--font-ui,system-ui,sans-serif);color:var(--ink);background:var(--bg)}main{max-width:560px;margin:0 auto;padding:96px 20px}h1{font-size:26px;margin:0 0 8px}p{color:var(--muted)}</style></head><body><main><h1>${esc(name)} is down for now</h1><p>It will be back. Nothing here is gone for good.</p></main></body></html>`;
  const enc = new TextEncoder();
  const html = 'text/html; charset=utf-8';
  return [
    { path: 'index.html', contentType: html, bytes: enc.encode(page) },
    { path: '404.html', contentType: html, bytes: enc.encode(page) },
    { path: 'robots.txt', contentType: 'text/plain; charset=utf-8', bytes: enc.encode('User-agent: *\nDisallow: /\n') },
  ];
}
