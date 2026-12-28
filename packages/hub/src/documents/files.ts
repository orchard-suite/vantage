/**
 * Pictures by content address (VAN-3039). A render in the hub writes a
 * file it draws as `vantage-file:<hash>`, never as its bytes, and records
 * the hash under the document with the blob it is kept at. The viewer
 * reads each one beside the bundle, through the reader's own access, and
 * keeps it for good, since the same bytes have the same address in every
 * version. A copy made to stand alone takes the bytes back in.
 */
import { mimeOf } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { ResourceData } from '../render/resources.ts';
import { assetKey, resourceInputs, type Attachment } from './assets.ts';
import { htmlSlideKey, htmlSlidePaths, slidePageOf } from './html-slides.ts';
import { sha256Bytes } from '../crypto.ts';

/** How a stored entry names a file it does not carry. The viewer and every standalone copy read this one form. */
export const FILE_SCHEME = 'vantage-file:';
/** How a stored entry names an HTML slide's own page: read through the same route, but never written into a copy that stands alone, which shows the slide's picture. */
export const PAGE_SCHEME = 'vantage-page:';

/** The type an HTML slide's page is kept and served as; the file route serves it under the slide's own policy. */
export const PAGE_TYPE = 'text/html; charset=utf-8';

const ADDRESS = /vantage-file:([0-9a-f]{64})/g;
const HASH = /^[0-9a-f]{64}$/;

/** What a render names in place of bytes: each picture, each HTML slide's drawn picture, and each HTML slide's own page, by its path. */
export interface FileAddresses {
  readonly files: Readonly<Record<string, string>>;
  readonly slides: Readonly<Record<string, string>>;
  readonly pages: Readonly<Record<string, string>>;
}

interface FileRow {
  readonly hash: string;
  readonly blob_key: string;
  readonly content_type: string;
}

/**
 * The addresses a render of one version names, recorded under its document
 * so the file route answers them. An attachment is kept by its content
 * hash; an HTML slide's picture by the hash of the page it is drawn
 * from, named only once it is drawn, and the page itself, kept here, by
 * its own hash.
 */
export async function fileAddresses(ctx: AppContext, scope: { orgId: string; documentId: string; attachments: readonly Attachment[]; yaml: string; files: Readonly<Record<string, Uint8Array>> }): Promise<FileAddresses> {
  const rows: FileRow[] = [];
  const files: Record<string, string> = {};
  for (const a of scope.attachments) {
    if (!mimeOf(a.path)) continue;
    files[a.path] = `${FILE_SCHEME}${a.hash}`;
    rows.push({ hash: a.hash, blob_key: assetKey(scope.orgId, a.hash), content_type: a.contentType });
  }
  const slides: Record<string, string> = {};
  const pages: Record<string, string> = {};
  const set = await sha256Bytes(new TextEncoder().encode(scope.attachments.map((a) => `${a.path}=${a.hash}`).join('\n')));
  for (const path of htmlSlidePaths(scope.yaml, scope.files)) {
    const mark = await pageMark(ctx, `${set}\n${path}`, path, scope.files);
    if (!mark) continue;
    const hash = mark.key.slice(mark.key.indexOf('/') + 1);
    if ((await ctx.blob.size(mark.key)) !== undefined) {
      slides[path] = `${FILE_SCHEME}${hash}`;
      rows.push({ hash, blob_key: mark.key, content_type: 'image/png' });
    }
    pages[path] = `${PAGE_SCHEME}${mark.page}`;
    rows.push({ hash: mark.page, blob_key: `pages/${mark.page}`, content_type: PAGE_TYPE });
  }
  await recordFiles(ctx.db, scope.documentId, rows);
  return { files, slides, pages };
}

/** An HTML slide's page, by the hash of its bytes, kept; and where its picture is kept. */
interface PageMark {
  readonly page: string;
  readonly key: string;
}

/**
 * Each slide's mark, by the slide and the version's files, made once in a
 * process however many renders ask, at once or one after another: a page
 * carries every picture its slide names, so making one is the most a
 * preview of a deck of large pictures costs.
 */
const marks = new Map<string, Promise<PageMark | undefined>>();
const MARKS_KEPT = 4000;

function pageMark(ctx: AppContext, id: string, path: string, files: Readonly<Record<string, Uint8Array>>): Promise<PageMark | undefined> {
  const held = marks.get(id);
  if (held) {
    marks.delete(id);
    marks.set(id, held);
    return held;
  }
  const made = (async (): Promise<PageMark | undefined> => {
    const page = await slidePageOf(path, files);
    const key = await htmlSlideKey(path, files);
    if (!page || key === undefined) return undefined;
    const pageKey = `pages/${page.hash}`;
    if ((await ctx.blob.size(pageKey)) === undefined) await ctx.blob.put(pageKey, page.bytes, PAGE_TYPE);
    return { page: page.hash, key };
  })();
  marks.set(id, made);
  made.catch(() => marks.delete(id));
  if (marks.size > MARKS_KEPT) marks.delete(marks.keys().next().value!);
  return made;
}

/** The version a render reads: whose files, and the text that names them. */
export interface Addressed {
  readonly org_id: string;
  readonly attachments: readonly Attachment[];
  readonly yaml: string;
}

/** A render's resources with every picture named by address, its own and those of the documents its pages name, each recorded under this document (VAN-3039). */
export async function addressed(ctx: AppContext, documentId: string, version: Addressed, read: ResourceData): Promise<ResourceData> {
  const addresses = await fileAddresses(ctx, { orgId: version.org_id, documentId, attachments: version.attachments, yaml: version.yaml, files: read.files });
  if (!read.others) return { ...read, addresses };
  const others: Record<string, NonNullable<ResourceData['others']>[string]> = {};
  for (const [slug, d] of Object.entries(read.others)) others[slug] = { ...d, addresses: await fileAddresses(ctx, { orgId: version.org_id, documentId, attachments: d.attachments, yaml: d.yaml, files: d.files }) };
  return { ...read, addresses, others };
}

/**
 * What a preview in the hub draws a version from: every picture by its
 * address, and no HTML slide's picture as bytes, so a deck of large
 * pictures never crosses to the drawing thread whole. `served` turns each
 * address its answer names into the document's file route, which the
 * reader's browser reads through their own access.
 */
export async function servedInputs(ctx: AppContext, scope: { workspaceId: string; documentId: string; address: string; version: Addressed }): Promise<{ resources: ResourceData; served: (text: string) => string }> {
  const { version } = scope;
  const read = await resourceInputs(ctx, { orgId: version.org_id, workspaceId: scope.workspaceId, attachments: version.attachments, yaml: version.yaml, slides: 'none' });
  const resources = await addressed(ctx, scope.documentId, version, read);
  const route = `/w/${scope.address}/api/bundle/file/`;
  return { resources, served: (text) => text.replace(/vantage-(?:file|page):([0-9a-f]{64})/g, (_all, hash: string) => `${route}${hash}`) };
}

async function recordFiles(db: Db, documentId: string, rows: readonly FileRow[]): Promise<void> {
  if (!rows.length) return;
  await db.query(
    `insert into document_files (document_id, hash, blob_key, content_type)
       select $1, r.hash, r.blob_key, r.content_type from jsonb_to_recordset($2::jsonb) as r(hash text, blob_key text, content_type text)
       on conflict (document_id, hash) do nothing`,
    [documentId, JSON.stringify(rows)],
  );
}

/** A file a render of this document named, or undefined. Documents with one content share one render, which recorded its files under whichever of them it ran for, so a copy reads them there. */
export async function documentFile(db: Db, documentId: string, hash: string): Promise<FileRow | undefined> {
  if (!HASH.test(hash)) return undefined;
  return (
    await db.query<FileRow>(
      `select f.hash, f.blob_key, f.content_type from document_files f
        where f.hash = $2 and f.document_id = any(array(select $1 union select o.document_id from versions v join versions o on o.hash = v.hash and o.org_id = v.org_id where v.document_id = $1))
        limit 1`,
      [documentId, hash],
    )
  )[0];
}

/** A bundle's text with every address it names turned back into the file's bytes, for a copy that stands alone. */
export async function inlineFiles(ctx: AppContext, documentId: string, text: string): Promise<string> {
  const hashes = [...new Set([...text.matchAll(ADDRESS)].map((m) => m[1]!))];
  if (!hashes.length) return text;
  const urls = new Map<string, string>();
  for (const hash of hashes) {
    const row = await documentFile(ctx.db, documentId, hash);
    const bytes = row ? await ctx.blob.get(row.blob_key) : undefined;
    if (row && bytes) urls.set(hash, `data:${row.content_type};base64,${Buffer.from(bytes).toString('base64')}`);
    else ctx.log.warn('files.inline.missing', { documentId, hash });
  }
  return text.replace(ADDRESS, (all, hash: string) => urls.get(hash) ?? all);
}
