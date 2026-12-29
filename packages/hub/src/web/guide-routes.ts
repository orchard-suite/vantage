/**
 * The guide's pages: Vantage's own at /guide, which every reader has, and
 * a program's at its document's address, which doc-page.ts sends here. A
 * program's space shows how its guide covers its features at ?tab=guide.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { timeZone } from '../day.ts';
import { notFound, SLIDE_PAGE_POLICY, unauthorized } from '../http.ts';
import { PAGE_TYPE } from '../documents/files.ts';
import { parseRange } from '../recordings.ts';
import { fileTypeOf, isFilm, isHtmlSlide } from '@vantage/render';
import type { GuideBook } from '../guide/book.ts';
import { guideHref, ORG_HREF, pageNamed, SHIPPED_HREF } from '../guide/book.ts';
import { coveredFeatures, healthOf, type GuideHealth } from '../guide/coverage.ts';
import { noGuide } from '../guide/draft.ts';
import { spaceGuide } from '../guide/of.ts';
import { guideView, orgPageView } from '../guide/read.ts';
import { marksOf, readerPlace, type CoveredFeature } from '../guide/seen.ts';
import { shippedFile, shippedGuide } from '../guide/shipped.ts';
import { sendPage, type Crumb, type FramePlace, type PageAction, type FrameNode } from './app-page.ts';
import { itemUrl } from './work-views.ts';

const DAYS = 'public, max-age=31536000, immutable';

/** A film, a picture, or a slide, whole or the one range a player asks for. A slide runs nothing and reaches nothing. */
export function mediaResponse(path: string, bytes: Uint8Array, range: string | undefined, cache: string): Response {
  const base = { 'content-type': isHtmlSlide(path) ? PAGE_TYPE : isFilm(path) ? 'video/mp4' : fileTypeOf(path) ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': cache, ...(isHtmlSlide(path) ? { 'content-security-policy': SLIDE_PAGE_POLICY } : {}) };
  const part = parseRange(range, bytes.byteLength);
  if (part === 'unsatisfiable') return new Response(null, { status: 416, headers: { ...base, 'content-range': `bytes */${bytes.byteLength}` } });
  if (!part) return new Response(bytes.slice(), { status: 200, headers: { ...base, 'content-length': String(bytes.byteLength) } });
  const cut = bytes.slice(part.start, part.end + 1);
  return new Response(cut, { status: 206, headers: { ...base, 'content-length': String(cut.byteLength), 'content-range': `bytes ${part.start}-${part.end}/${bytes.byteLength}` } });
}

/** The acts of a guide's top bar: its star, and a link to the page the reader is on. */
export const guideActs = (ctx: AppContext, book: GuideBook, page: string | undefined, star: { readonly on: boolean; readonly act: string }): readonly PageAction[] => [
  { label: star.on ? `Remove the star from ${book.name}` : `Star ${book.name}`, icon: 'star', pressed: star.on, act: star.act },
  { label: 'Copy the link', icon: 'link', copy: new URL(guideHref(book, page), ctx.config.PUBLIC_URL).toString() },
];

/** Sends a guide's home or one of its pages, in the frame its own place gives it. */
export async function sendGuide(ctx: AppContext, c: Context<HubEnv>, p: Principal, book: GuideBook, page: string | undefined, at: { readonly place: FramePlace; readonly node?: FrameNode; readonly crumbs: readonly Crumb[]; readonly actions?: readonly PageAction[] }): Promise<Response> {
  // A page's old name opens it at the address it has now.
  const now = page === undefined ? undefined : pageNamed(book, page)?.id;
  if (now !== undefined && now !== page) return c.redirect(guideHref(book, now));
  const view = await guideView(ctx, p, book, page, c.req.query('path'), c.req.query('quiz'));
  if (!view) throw notFound(`page ${page} of ${book.name}`);
  const crumbs: Crumb[] = [...at.crumbs, ...(view.page ? [{ label: book.name, href: book.href }, { label: view.page.title }] : [{ label: book.name }])];
  ctx.log.debug('guide.render', { userId: p.userId, guide: book.address, page: page ?? null });
  return sendPage(ctx, c, { title: view.page ? `${view.page.title}, ${book.name}` : book.name, place: at.place, ...(at.node ? { node: at.node } : {}), crumbs, ...(at.actions ? { actions: at.actions } : {}), view: { kind: 'guide', ...view } });
}

export function guideRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const own = async (c: Context<HubEnv>, page?: string): Promise<Response> => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const book = shippedGuide();
    const starred = Boolean((await readerPlace(ctx.dbRead, p, book.key)).starred);
    return sendGuide(ctx, c, p, book, page, { place: { kind: 'library' }, crumbs: [{ label: 'Library', href: '/library' }], actions: guideActs(ctx, book, page, { on: starred, act: `star:${book.key}` }) });
  };
  app.get(SHIPPED_HREF, (c) => own(c));
  // The organization's own pages, inside Vantage's guide.
  app.get(ORG_HREF, (c) => c.redirect(SHIPPED_HREF));
  app.get(`${ORG_HREF}/:page`, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const name = c.req.param('page');
    const book = shippedGuide();
    const [view, place] = await Promise.all([orgPageView(ctx, p, name), readerPlace(ctx.dbRead, p, book.key)]);
    if (!view?.page) throw notFound(`page ${name} of your organization's guide`);
    const href = `${ORG_HREF}/${encodeURIComponent(view.page.id)}`;
    if (view.page.id !== name) return c.redirect(href);
    const [star] = guideActs(ctx, book, undefined, { on: Boolean(place.starred), act: `star:${book.key}` });
    return sendPage(ctx, c, { title: `${view.page.title}, ${book.name}`, place: { kind: 'library' }, crumbs: [{ label: 'Library', href: '/library' }, { label: book.name, href: SHIPPED_HREF }, { label: view.page.title }], actions: [star!, { label: 'Copy the link', icon: 'link', copy: new URL(href, ctx.config.PUBLIC_URL).toString() }], view: { kind: 'guide', ...view } });
  });
  app.get(`${SHIPPED_HREF}/:page`, (c) => own(c, c.req.param('page')));

  // Public, as the fonts are: a picture of made-up work, from the release itself.
  app.get('/assets/guide/*', (c) => {
    const path = decodeURIComponent(new URL(c.req.url).pathname.slice('/assets/guide/'.length));
    const bytes = shippedFile(path);
    if (!bytes) throw notFound('guide file');
    return mediaResponse(path, bytes, c.req.header('range'), DAYS);
  });
  return app;
}

export interface GuideRow {
  /** What a press sends: the page, or `feature:<id>` for one that has none. */
  readonly page: string;
  readonly title: string;
  readonly href?: string;
  readonly place: string;
  readonly says: string;
  /** The item its draft is on. */
  readonly draft?: { readonly key: string; readonly href: string };
  /** Its feature is gone, so the page goes or is kept. */
  readonly gone?: true;
}

export interface GuideCover {
  /** The guide the program has, none yet for one that has not started. */
  readonly guide?: { readonly address: string; readonly name: string; readonly href: string };
  readonly features: number;
  readonly right: number;
  readonly maybe: number;
  readonly none: number;
  readonly outOfDate: readonly GuideRow[];
  readonly noPage: readonly GuideRow[];
  readonly upToDate: readonly GuideRow[];
  /** No catalog answered, so nothing here is counted. */
  readonly unread?: true;
  /** The reader may answer for the guide: they write in its space. */
  readonly may: boolean;
}

const dayOf = (since: string): string | undefined => (/^\d{4}-\d{2}-\d{2}/.test(since) ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(since)) : undefined);

function coverOf(ws: AccessibleWorkspace, book: GuideBook | undefined, h: GuideHealth): GuideCover {
  // A page of no feature is a topic of its own: it is read, and it covers nothing.
  const right = h.right.filter((x) => book?.pages.get(x.page)?.features.length);
  const draft = (key: string | undefined): Pick<GuideRow, 'draft'> => (key ? { draft: { key, href: itemUrl(ws.slug, key) } } : {});
  const row = (x: GuideHealth['maybe'][number]): GuideRow => ({ page: x.page, title: x.title, ...(book ? { href: guideHref(book, x.page) } : {}), place: x.place, says: x.says ?? '', ...draft(x.draft), ...(x.why === 'gone' ? { gone: true as const } : {}) });
  return {
    ...(book ? { guide: { address: book.address, name: book.name, href: book.href } } : {}),
    features: h.features,
    right: right.length,
    maybe: h.maybe.length,
    none: h.none.length,
    outOfDate: h.maybe.map(row),
    noPage: h.none.map((n) => ({ page: `feature:${n.feature.id}`, title: n.feature.title, place: n.feature.domain, says: n.feature.since ? `Released ${dayOf(n.feature.since) ?? `in ${n.feature.since}`}.` : 'Released.', ...draft(n.draft) })),
    upToDate: right.map(row),
    may: ws.role === 'author',
  };
}

/** The features of a program with no guide: none has a page, and a page may be asked for already. */
async function noneYet(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, live: readonly CoveredFeature[]): Promise<GuideHealth['none']> {
  const marks = await marksOf(ctx.dbRead, p.orgId, noGuide(ws));
  return live.map((feature) => {
    const item = marks.get(`feature:${feature.id}`)?.item;
    return { feature, ...(item ? { draft: item } : {}) };
  });
}

/** How a program's guide covers its features. Where no catalog answers what they are, it says only which guide the program has. */
export async function guideCover(ctx: AppContext, p: Principal, ws: AccessibleWorkspace): Promise<GuideCover> {
  const book = await spaceGuide(ctx, p, ws);
  const features = await coveredFeatures(ctx, p, ws, book);
  if (!features) return { ...coverOf(ws, book, { features: 0, right: [], maybe: [], none: [] }), unread: true };
  const live = features.filter((f) => f.status === 'released' || f.status === 'preview');
  const h: GuideHealth = book ? await healthOf(ctx, p, book, features, timeZone()) : { features: live.length, right: [], maybe: [], none: await noneYet(ctx, p, ws, live) };
  return coverOf(ws, book, h);
}
