/**
 * Exit and backup: a workspace exports as a zip of YAML plus its files
 * (pictures and icon files at the paths the YAML names) and artifacts, and
 * imports from the same zip or from a single .vantage.yaml. The YAML is
 * the truth; files sit beside it so the folder renders without the hub,
 * and artifacts ride along so it reads without rendering. A file whose
 * document has errors is refused like any save and named in the outcome
 * with its errors; the files beside it still import.
 *
 * A whole workspace exports whole (VAN-3045): beside the documents, under
 * `_hub/`, its records, its items with their history, its comments, and
 * the identity manifest. An import into another hub keeps every id, key,
 * number, and old address; a thing whose id this hub already gives to
 * another is refused, and a document whose id is taken comes in as a copy.
 */
import { hiddenIn, NOTHING_HIDDEN, readerNarrowing, shownDocument } from './access/narrowing.ts';
import { narrowFiles, narrowYaml, type Narrowing } from './access/narrow.ts';
import { unzipSync, zipSync } from 'fflate';
import type { AppContext } from './context.ts';
import { artifactsFor, headVersion, listDocuments, documentById, documentBySlug, type DocumentRow, type VersionRow } from './documents/repo.ts';
import { saveDocument, type SaveResult } from './documents/save.ts';
import type { Principal } from './auth/principal.ts';
import type { Surface } from './audit.ts';
import { loadStored, type ImportMap } from './documents/model.ts';
import { readAttachments, storeAssets } from './documents/assets.ts';
import { storedBundle } from './documents/derived.ts';
import { documentFiles } from '@vantage/render';
import { forbidden, HttpError } from './http.ts';
import type { Finding } from './render/tasks.ts';
import { buildManifest, exportedDocumentId, MANIFEST_PATH, restoreAliases, seedParts, unseedParts, type Manifest } from './transfer/manifest.ts';
import { exportRecords, importRecords, reindexRecords } from './transfer/records.ts';
import { exportItems, importItems } from './transfer/items.ts';
import { COMMENTS_PATH, exportComments, importComments } from './transfer/comments.ts';
import { HUB_DIR, idTaken, People, peopleNamed, type JsonRow, type KeptLine, type PeopleFile } from './transfer/rows.ts';

const PEOPLE_PATH = `${HUB_DIR}/people.json`;

export interface ExportOutcome {
  readonly zip: Uint8Array;
  readonly documents: number;
  readonly files: number;
  readonly records: number;
  readonly items: number;
}

/** A zip of the workspace; one document's alone with `documentSlug`. `reader` is who exports: each record's text is written as they read it. */
export async function exportWorkspace(ctx: AppContext, workspaceId: string, opts: { documentSlug?: string | undefined; reader?: Principal | undefined } = {}): Promise<ExportOutcome> {
  const log = ctx.log.child({ task: 'export', workspaceId });
  log.info('export.start', { document: opts.documentSlug ?? null });
  // A whole export carries every thing's id and every comment, to move the workspace to another hub: its reader must see all of it.
  if (!opts.documentSlug && opts.reader && (await hiddenIn(ctx.db, opts.reader, workspaceId)) !== NOTHING_HIDDEN) throw forbidden('part of this space is restricted from you, and a whole export carries all of it (VAN-2012); export its documents one at a time');
  // An export is a way out like any other: what is restricted away from its reader stays out (VAN-2012).
  const docs = opts.documentSlug ? [opts.reader ? await shownDocument(ctx.db, opts.reader, workspaceId, opts.documentSlug) : await documentBySlug(ctx.db, workspaceId, opts.documentSlug)].filter((d) => d !== undefined) : await listDocuments(ctx.db, workspaceId, opts.reader);
  const files: Record<string, Uint8Array> = {};
  const enc = new TextEncoder();
  for (const doc of docs) {
    const head = await headVersion(ctx.db, doc);
    if (!head) {
      log.debug('export.skip', { documentId: doc.id, reason: 'no versions' });
      continue;
    }
    await exportDocumentInto(ctx, files, doc.slug, head, opts.reader ? await readerNarrowing(ctx.db, opts.reader, doc) : undefined);
  }
  const whole = opts.documentSlug ? { records: 0, items: 0 } : await exportHub(ctx, workspaceId, opts.reader, files);
  const zip = zipSync(files, { level: 6 });
  log.info('export.end', { documents: docs.length, files: Object.keys(files).length, bytes: zip.byteLength, ...whole });
  return { zip, documents: docs.length, files: Object.keys(files).length, ...whole };
}

/**
 * One document at one version into an export's files, under `dir`: its
 * YAML, imports, pins, and attachments, then what the hub drew. A narrowed
 * document goes out as its text alone, since what the hub drew holds every
 * page whole.
 */
export async function exportDocumentInto(ctx: AppContext, files: Record<string, Uint8Array>, dir: string, version: VersionRow, n: Narrowing | undefined): Promise<void> {
  const enc = new TextEncoder();
  const slug = dir.split('/').pop()!;
  files[`${dir}/${slug}.vantage.yaml`] = enc.encode(narrowYaml(n, version.yaml));
  for (const [path, text] of Object.entries(version.imports)) files[`${dir}/imports/${path}`] = enc.encode(text);
  if (Object.keys(version.pins).length) files[`${dir}/pins.json`] = enc.encode(JSON.stringify(version.pins, null, 2));
  for (const [path, bytes] of Object.entries(narrowFiles(n, await readAttachments(ctx, version.org_id, version.attachments)))) files[`${dir}/${path}`] = bytes;
  if (n) {
    ctx.log.info('export.narrowed', { documentId: version.document_id, pages: n.pages.size, sectionPages: n.sections.size });
    return;
  }
  const bundle = await storedBundle(ctx, version);
  if (bundle) files[`${dir}/artifacts/bundle.json`] = enc.encode(bundle.bundle);
  for (const a of await artifactsFor(ctx.db, version.hash)) {
    // The bundle carries every view's entry.
    if (a.kind === 'bundle' || a.kind === 'view') continue;
    const bytes = await ctx.blob.get(a.blob_key);
    if (!bytes) {
      ctx.log.warn('export.artifact.missing', { key: a.blob_key });
      continue;
    }
    files[`${dir}/artifacts/${a.kind === 'html' ? 'index.html' : `${a.view_id}.${a.kind}`}`] = bytes;
  }
}

/** What a whole workspace holds beside its documents, under `_hub/`. */
async function exportHub(ctx: AppContext, workspaceId: string, reader: Principal | undefined, files: Record<string, Uint8Array>): Promise<{ records: number; items: number }> {
  const enc = new TextEncoder();
  const ws = (await ctx.db.query<{ id: string; org_id: string; slug: string }>('select id, org_id, slug from workspaces where id = $1', [workspaceId]))[0];
  if (!ws) return { records: 0, items: 0 };
  const records = await exportRecords(ctx, reader, ws, files);
  const items = await exportItems(ctx, ws.org_id, ws.id, files);
  const comments = await exportComments(ctx.db, ws.id);
  if (comments.length) files[COMMENTS_PATH] = enc.encode(JSON.stringify(comments, null, 2));
  files[MANIFEST_PATH] = enc.encode(JSON.stringify(await buildManifest(ctx.db, ws.org_id, { id: ws.id, slug: ws.slug }), null, 2));
  const people: PeopleFile = await peopleNamed(ctx.db, ws.org_id, [...records.rows, ...items.rows, ...comments]);
  files[PEOPLE_PATH] = enc.encode(JSON.stringify(people, null, 2));
  return { records: records.records, items: items.items };
}

export interface ImportActor {
  readonly orgId: string;
  readonly userId: string | null;
  /** Who imports; a kind's base in another workspace must be one they can read. */
  readonly writer?: Principal | undefined;
  /** What a new document is, when the import goes into an area of a space: one of the kinds the area holds (VAN-2040). */
  readonly as?: string | undefined;
  readonly who: string;
  readonly surface: Surface;
}

/** A document saved: its id is the one it had in the export, unless `note` says why it took another. */
export type ImportResult = { file: string; status: SaveResult['status']; document: string; id: string; note?: string } | { file: string; status: 'refused'; errors: readonly Finding[] };

export interface ImportOutcome {
  readonly results: ImportResult[];
  /** What became of each record, item, comment, and old address a whole-workspace export brought; empty for any other import. */
  readonly things: KeptLine[];
}

/** Imports a zip produced by export, or any zip holding `*.vantage.yaml` files, or one YAML text. */
export async function importWorkspace(ctx: AppContext, actor: ImportActor, workspaceId: string, input: { zip?: Uint8Array; yaml?: string; name?: string }): Promise<ImportOutcome> {
  const log = ctx.log.child({ task: 'import', workspaceId });
  const dec = new TextDecoder();
  const things: KeptLine[] = [];
  const results: ImportOutcome['results'] = [];
  const save = async (file: string, yaml: string, imports: ImportMap, name: string | undefined, entries: Readonly<Record<string, Uint8Array>> = {}, manifest?: Manifest): Promise<void> => {
    const slug = file.split('/').pop()!.replace(/\.vantage\.yaml$/, '');
    const place = await placeDocument(ctx, actor.orgId, workspaceId, slug, manifest);
    const existing = place.existing;
    // The files the document names, in its YAML or its pages, found beside it in the zip.
    const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
    const model = loadStored(yaml, imports).model;
    const found: Record<string, Uint8Array> = {};
    const beside = { read: (ref: string): Uint8Array | undefined => entries[`${dir}${ref}`] };
    for (const ref of model ? documentFiles(model, beside) : []) {
      const bytes = entries[`${dir}${ref}`];
      if (bytes) found[ref] = bytes;
      else log.warn('import.file.missing', { file, ref });
    }
    const attachments = await storeAssets(ctx, actor.orgId, found);
    // A document that keeps its id keeps its parts' ids: they wait, gone, for the save to name them.
    const seeded = place.newId && manifest ? await seedParts(ctx.db, actor.orgId, workspaceId, manifest, place.newId) : [];
    let r: SaveResult;
    try {
      r = await saveDocument(ctx, { orgId: actor.orgId, workspaceId, documentId: existing?.id, newId: place.newId, name, slug, yaml, imports, attachments, message: `import ${file}`, authorUserId: actor.userId, writer: actor.writer, placed: place.newId ? { carried: true } : { as: actor.as }, who: actor.who, surface: actor.surface });
    } catch (err) {
      await unseedParts(ctx.db, seeded);
      // A file the hub refuses (its checks, or a kind whose prefix another kind holds) is refused alone; the rest still import.
      if (!(err instanceof HttpError) || (err.status !== 422 && err.status !== 400)) throw err;
      const errors = err.status === 422 ? ((err.details?.['errors'] ?? []) as readonly Finding[]) : [{ code: 'refused', message: err.message }];
      results.push({ file, status: 'refused', errors });
      log.info('import.document.refused', { file, errors: errors.length });
      return;
    }
    if (r.status === 'conflict') await unseedParts(ctx.db, seeded);
    results.push({ file, status: r.status, document: r.document.slug, id: r.document.id, ...(place.note ? { note: place.note } : {}) });
    log.info('import.document', { file, status: r.status, documentId: r.document.id, existed: Boolean(existing) });
  };
  log.info('import.start', { kind: input.zip ? 'zip' : 'yaml' });
  if (input.yaml !== undefined) {
    await save(`${input.name ?? 'document'}.vantage.yaml`, input.yaml, {}, input.name);
  } else if (input.zip) {
    const entries = unzipSync(input.zip);
    const manifest = entries[MANIFEST_PATH] ? (JSON.parse(dec.decode(entries[MANIFEST_PATH])) as Manifest) : undefined;
    const yamlFiles = Object.keys(entries).filter((k) => k.endsWith('.vantage.yaml') && !k.includes('/imports/'));
    for (const file of yamlFiles) {
      const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
      const imports: Record<string, string> = {};
      for (const [k, v] of Object.entries(entries)) {
        if (k.startsWith(`${dir}imports/`)) imports[k.slice(`${dir}imports/`.length)] = dec.decode(v);
      }
      await save(file, dec.decode(entries[file]!), imports, undefined, entries, manifest);
    }
    if (!yamlFiles.length) log.warn('import.empty', { entries: Object.keys(entries).length });
    if (manifest) things.push(...(await importHub(ctx, actor.orgId, workspaceId, entries, manifest)));
  }
  log.info('import.end', { documents: results.length, things: things.length, refused: things.filter((t) => t.status === 'refused').length });
  return { results, things };
}

/**
 * Where a document of an import goes: the one here with its exported id,
 * or the workspace's document with its slug (as any import does), or a new
 * document that keeps its exported id. When another thing in this hub
 * holds that id, it is a copy with an id of its own.
 */
async function placeDocument(ctx: AppContext, orgId: string, workspaceId: string, slug: string, manifest: Manifest | undefined): Promise<{ existing: DocumentRow | undefined; newId?: string; note?: string }> {
  const exported = manifest ? exportedDocumentId(manifest, slug) : undefined;
  const byId = exported ? await documentById(ctx.db, exported) : undefined;
  if (byId && byId.workspace_id === workspaceId && byId.org_id === orgId) return { existing: byId };
  const bySlug = await documentBySlug(ctx.db, workspaceId, slug);
  if (bySlug) return { existing: bySlug, ...(exported && exported !== bySlug.id ? { note: `saved over the document here at ${slug}; its id ${exported} stays with the document that holds it` } : {}) };
  if (!exported) return { existing: undefined };
  if (await idTaken(ctx.db, exported)) return { existing: undefined, note: `its id ${exported} is another thing's in this hub, so this is a copy with an id of its own` };
  return { existing: undefined, newId: exported };
}

/** Records, items, comments, and old addresses, once the documents are in: each kept with its id, or refused with why. */
async function importHub(ctx: AppContext, orgId: string, workspaceId: string, entries: Readonly<Record<string, Uint8Array>>, manifest: Manifest): Promise<KeptLine[]> {
  const dec = new TextDecoder();
  const people = await People.of(ctx.db, orgId, entries[PEOPLE_PATH] ? (JSON.parse(dec.decode(entries[PEOPLE_PATH])) as PeopleFile) : {});
  const records = await importRecords(ctx.db, orgId, workspaceId, entries, people);
  const items = await importItems(ctx, orgId, workspaceId, entries, people);
  const comments = entries[COMMENTS_PATH] ? await importComments(ctx.db, orgId, workspaceId, JSON.parse(dec.decode(entries[COMMENTS_PATH])) as JsonRow[], people) : [];
  const aliases = await restoreAliases(ctx.db, orgId, workspaceId, manifest);
  await reindexRecords(ctx.db, orgId, records.kept);
  return [...records.lines, ...items, ...comments, ...aliases];
}
