/**
 * The organization's own pages inside Vantage's guide (VAN-5098). An
 * admin names one guide document as the organization's. From then on
 * everyone signed in reads its pages at /guide/at, each where they have
 * what it is about, and the space that holds it stays as open or closed as
 * it was. So an agent few people have is never told of to the rest: not on
 * a page, not in a search, and not by its files.
 */
import { framesOf, practiceOf, type Model } from '@vantage/model';
import type { AssetSource } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireDocumentAt } from '../text/things.ts';
import { RESTRICTED } from '../authz.ts';
import type { Db } from '../db/db.ts';
import { documentById, headVersion, type DocumentRow } from '../documents/repo.ts';
import { badRequest } from '../http.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { ORG_HREF, type GuideBook, type GuidePage } from './book.ts';
import { guideHits, type GuideHit } from './hits.ts';
import { documentGuide, guideFor } from './of.ts';
import { awayPages } from './seen.ts';
import { heldBy, isSubject, shownTo, type Held } from './subjects.ts';

/** Where an agent reads the organization's pages: `help/at`, and `help/at/<page>`. */
export const ORG_GUIDE = 'help/at';
const KEY = 'guide';

/** The document an admin named as the organization's guide, by its id; none until one is. */
export async function orgGuideKey(db: Db, orgId: string): Promise<string | undefined> {
  const at = ((await orgSetting(db, orgId, KEY)) as { readonly document?: string } | undefined)?.document;
  return at || undefined;
}

export interface OrgGuideAt {
  readonly doc: DocumentRow;
  readonly space: { readonly id: string; readonly slug: string; readonly name: string };
}

/** The named document and its space; none when it is gone, or its space was archived or became restricted. */
export async function orgGuideAt(db: Db, orgId: string): Promise<OrgGuideAt | undefined> {
  const key = await orgGuideKey(db, orgId);
  const doc = key ? await documentById(db, key) : undefined;
  const ws = doc?.org_id === orgId ? await workspaceById(db, doc.workspace_id) : undefined;
  return doc && ws && !ws.disabled_at && ws.level !== RESTRICTED ? { doc, space: { id: ws.id, slug: ws.slug, name: ws.name } } : undefined;
}

/** Names a guide document as the organization's, or none. */
export async function nameOrgGuide(ctx: AppContext, p: Principal, address: string | null): Promise<void> {
  if (address === null) return setOrgSetting(ctx.db, p.orgId, KEY, {});
  const [workspace, document, ...rest] = address.split('/');
  if (!workspace || !document || rest.length) throw badRequest(`${address} names no document: say space/document`);
  const { ws, doc, head } = await requireDocumentAt(ctx, p, { workspace, document }, 'viewer');
  if (ws.level === RESTRICTED) throw badRequest(`${ws.name} is restricted, and these pages are for everyone. Keep the guide in a space that is not.`);
  if (!head || !(await documentGuide(ctx, ws.slug, doc, head))) throw badRequest(`${address} is no guide: it has no guide: block (guide#a-guide)`);
  await setOrgSetting(ctx.db, p.orgId, KEY, { document: doc.id });
  ctx.log.info('guide.organization', { document: doc.id });
}

export interface OrgGuide {
  /** The pages this reader may read, and nothing of the others. */
  readonly book: GuideBook;
  readonly space: OrgGuideAt['space'];
  readonly held: ReadonlyMap<string, Held>;
}

/** The files a page of a guide shows: each path it names without its ending, with what a practice and a deck of it name. */
function filesOf(model: Model, assets: AssetSource, page: GuidePage): string[] {
  const stem = (path: string): string => path.replace(/\.[a-z0-9]+$/i, '');
  return [...page.text.matchAll(/\]\(([^)\s]+)\)/g)].flatMap((m) => {
    const at = m[1]!;
    if (at.startsWith('view:')) {
      const view = model.views.find((v) => v.id === at.slice(5).split('#')[0]);
      return view && view.kind !== 'doc' ? [...JSON.stringify(view).matchAll(/"([^"\\]+\.[a-z0-9]+)"/gi)].map((x) => stem(x[1]!)) : [];
    }
    const practice = at.endsWith('.json') ? practiceOf(assets.read(at)) : undefined;
    return [stem(at), ...(practice ? framesOf(at, practice).map(stem) : [])];
  });
}

/** A guide without some of its pages, or any file only they show. */
export function without(book: GuideBook, hidden: ReadonlySet<string>): GuideBook {
  if (!hidden.size) return book;
  const [kept, gone] = [[...book.pages.values()].filter((p) => !hidden.has(p.id)), [...book.pages.values()].filter((p) => hidden.has(p.id))];
  const shown = new Set(kept.flatMap((p) => filesOf(book.model, book.assets, p)));
  const only = [...new Set(gone.flatMap((p) => filesOf(book.model, book.assets, p)))].filter((x) => !shown.has(x));
  const closed = (path: string): boolean => only.some((x) => path === x || path.startsWith(`${x}.`));
  return {
    ...book,
    pages: new Map(kept.map((p) => [p.id, p])),
    was: new Map([...book.was].filter(([, id]) => !hidden.has(id))),
    model: { ...book.model, views: book.model.views.filter((v) => !hidden.has(v.id)) },
    assets: { read: (path) => (closed(path) ? undefined : book.assets.read(path)), href: (path) => (closed(path) ? undefined : book.assets.href?.(path)) },
    whole: book.whole ?? book,
  };
}

/** The named guide without what is kept from this reader in its space. It may still tell of an agent they were not given. */
async function openBook(ctx: AppContext, p: Principal): Promise<{ readonly book: GuideBook; readonly space: OrgGuideAt['space'] } | undefined> {
  const at = await orgGuideAt(ctx.dbRead, p.orgId);
  const head = at ? await headVersion(ctx.dbRead, at.doc) : undefined;
  const book = at && head ? await guideFor(ctx, { userId: p.userId, teamIds: p.teamIds, open: true }, at.space.slug, at.doc, head, { address: ORG_GUIDE, href: ORG_HREF }) : undefined;
  return at && book && { book, space: at.space };
}

/** The organization's guide as one reader has it; none where no document is named. */
export async function orgGuide(ctx: AppContext, p: Principal): Promise<OrgGuide | undefined> {
  const at = await openBook(ctx, p);
  if (!at) return undefined;
  const [held, away] = await Promise.all([heldBy(ctx, p), awayPages(ctx.dbRead, p.orgId, at.book.key)]);
  const shown = await shownTo(ctx, p, held, at.book.pages.values());
  return { book: without(at.book, new Set([...at.book.pages.values()].filter((x) => away.has(x.id) || !shown(x)).map((x) => x.id))), space: at.space, held };
}

/** The organization's pages that answer what a person typed. Who has what is read only when some page does. */
export async function orgHits(ctx: AppContext, p: Principal, typed: string, most: number): Promise<GuideHit[]> {
  const at = await openBook(ctx, p);
  return at && guideHits(typed, 1, at.book).length ? guideHits(typed, most, (await orgGuide(ctx, p))!.book) : [];
}

/** The page of a guide about an agent or a tool, by the subject it names. */
export const pageAbout = (book: Pick<GuideBook, 'pages'>, subject: string): GuidePage | undefined => (isSubject(subject) ? [...book.pages.values()].find((x) => x.features.includes(subject)) : undefined);
