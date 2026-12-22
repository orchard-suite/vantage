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
import { assetKey, type Attachment } from './assets.ts';
import { htmlSlideKey, htmlSlidePaths, slidePageOf } from './html-slides.ts';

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
 * from, and the page itself, kept here, by its own hash.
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
  for (const path of htmlSlidePaths(scope.yaml, scope.files)) {
    const key = await htmlSlideKey(path, scope.files);
    const page = await slidePageOf(path, scope.files);
    if (key === undefined || !page) continue;
    const hash = key.slice(key.indexOf('/') + 1);
    slides[path] = `${FILE_SCHEME}${hash}`;
    rows.push({ hash, blob_key: key, content_type: 'image/png' });
    const pageKey = `pages/${page.hash}`;
    if ((await ctx.blob.size(pageKey)) === undefined) await ctx.blob.put(pageKey, page.bytes, PAGE_TYPE);
    pages[path] = `${PAGE_SCHEME}${page.hash}`;
    rows.push({ hash: page.hash, blob_key: pageKey, content_type: PAGE_TYPE });
  }
  await recordFiles(ctx.db, scope.documentId, rows);
  return { files, slides, pages };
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

/** A file a render of this document named, or undefined. */
export async function documentFile(db: Db, documentId: string, hash: string): Promise<FileRow | undefined> {
  if (!HASH.test(hash)) return undefined;
  return (await db.query<FileRow>('select hash, blob_key, content_type from document_files where document_id = $1 and hash = $2', [documentId, hash]))[0];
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
