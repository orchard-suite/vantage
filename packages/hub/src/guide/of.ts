/**
 * Which guide a space or an address has: the program Vantage itself is
 * reads the guide its own release carries, and any other program's is the
 * document of its space that has a `guide:` block. A reader gets a guide
 * they may open, and nothing where there is none.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { DocumentRow, VersionRow } from '../documents/repo.ts';
import { headVersion } from '../documents/repo.ts';
import { readAttachments } from '../documents/assets.ts';
import { readerNarrowing, shownDocument, type Reader } from '../access/narrowing.ts';
import { narrowFiles, narrowingKey, narrowYaml, type Narrowing } from '../access/narrow.ts';
import { programKey } from '../catalog/features.ts';
import { isFilm, isHtmlSlide, mimeOf } from '@vantage/render';
import { requireDocumentAt } from '../text/things.ts';
import { HttpError } from '../http.ts';
import { guideBook, type GuideBook } from './book.ts';
import { ORG_GUIDE, orgGuide } from './org.ts';
import { SHIPPED_KEY, shippedFeatures, shippedGuide } from './shipped.ts';

/** Guides read lately, by the version they are of: a guide's pages are read many times between two writes. */
const held = new Map<string, GuideBook | null>();
const HELD_MAX = 40;

/** Where a guide is served, when that is not at its own document. */
export interface ServedAt {
  readonly address: string;
  readonly href: string;
}

/** A saved document as a guide; none when it is no guide. */
export async function documentGuide(ctx: AppContext, slug: string, doc: DocumentRow, head: VersionRow, at?: ServedAt): Promise<GuideBook | undefined> {
  return bookOf(ctx, slug, doc, head, at, undefined);
}

/** A saved document as a guide, as one reader may read it: a page kept from them is gone, and a section is cut (VAN-2012). */
export async function guideFor(ctx: AppContext, p: Reader, slug: string, doc: DocumentRow, head: VersionRow, at?: ServedAt): Promise<GuideBook | undefined> {
  const whole = await bookOf(ctx, slug, doc, head, at, undefined);
  const narrowed = whole ? await readerNarrowing(ctx.dbRead, p, doc) : undefined;
  if (!whole || !narrowed) return whole;
  const book = await bookOf(ctx, slug, doc, head, at, narrowed);
  return book && { ...book, whole };
}

async function bookOf(ctx: AppContext, slug: string, doc: DocumentRow, head: VersionRow, served: ServedAt | undefined, narrowed: Narrowing | undefined): Promise<GuideBook | undefined> {
  if (!/^guide:/m.test(head.yaml)) return undefined;
  const { address, href } = served ?? { address: `${slug}/${doc.slug}`, href: `/w/${encodeURIComponent(slug)}/${encodeURIComponent(doc.slug)}` };
  const at = `${address}@${head.id}${narrowed ? `|${narrowingKey(narrowed)}` : ''}`;
  const had = held.get(at);
  if (had !== undefined) return had ?? undefined;
  const files = narrowFiles(narrowed, await readAttachments(ctx, doc.org_id, head.attachments));
  // A film, a picture, or a slide is fetched by its address, never carried in the page.
  const hrefs = Object.fromEntries(Object.keys(files).filter((f) => mimeOf(f) || isFilm(f) || isHtmlSlide(f)).map((f) => [f, `/api/v1/help/files?${new URLSearchParams({ guide: address, path: f, v: head.id })}`]));
  const book = guideBook({ key: doc.id, address, href, version: head.id, yaml: narrowYaml(narrowed, head.yaml), files, hrefs });
  if (held.size >= HELD_MAX) held.delete(held.keys().next().value!);
  held.set(at, book ?? null);
  return book;
}

/** Whether a space is the one of the program this release is. */
export const isShipped = (ws: { readonly program?: string | null; readonly scope?: string | null }): boolean => programKey(ws) === shippedFeatures().program;

/** The guide of a space's program, as the reader may open it. */
export async function spaceGuide(ctx: AppContext, p: Principal, ws: AccessibleWorkspace): Promise<GuideBook | undefined> {
  if (isShipped(ws)) return shippedGuide();
  const row = (await ctx.dbRead.query<{ slug: string }>("select slug from documents where workspace_id = $1 and form = 'guide' order by created_at limit 1", [ws.id]))[0];
  const doc = row ? await shownDocument(ctx.dbRead, p, ws.id, row.slug) : undefined;
  const head = doc ? await headVersion(ctx.dbRead, doc) : undefined;
  return doc && head ? guideFor(ctx, p, ws.slug, doc, head) : undefined;
}

/** The guide an address names: `help`, `help/at` for the organization's own pages, or a document of a space. */
export async function guideAt(ctx: AppContext, p: Principal, address: string): Promise<GuideBook> {
  if (address === SHIPPED_KEY) return shippedGuide();
  if (address === ORG_GUIDE) {
    const own = await orgGuide(ctx, p);
    if (!own) throw new HttpError(404, 'no guide of the organization is named yet');
    return own.book;
  }
  const [workspace, document, ...rest] = address.split('/');
  if (!workspace || !document || rest.length) throw new HttpError(400, `${address} names no guide: ${SHIPPED_KEY}, or space/document`);
  const { ws, doc, head } = await requireDocumentAt(ctx, p, { workspace, document }, 'viewer');
  const book = await guideFor(ctx, p, ws.slug, doc, head);
  if (!book) throw new HttpError(404, `${address} is no guide: it has no guide: block (guide#a-guide)`);
  return book;
}
