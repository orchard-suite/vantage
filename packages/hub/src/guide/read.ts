/**
 * A guide as one reader sees it: the pages that are not put away, their
 * path and the pages they read, and whether the page they are on may be
 * out of date. The page, the help beside it, and the API all read through
 * here.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces } from '../authz.ts';
import { timeZone } from '../day.ts';
import { linksFor } from '../text/links.ts';
import type { KeyLinks } from '@vantage/model';
import { keysOf } from '../web/decisions-page.ts';
import { guidePageView, guideTree, type GuideAsk, type GuideView } from '../web/guide-model.ts';
import { pageNamed, type GuideBook } from './book.ts';
import { coveredFeatures, healthOf, pageOf, shippedCovered } from './coverage.ts';
import { SHIPPED_KEY } from './shipped.ts';
import { awayPages, readerPlace, type CoveredFeature } from './seen.ts';

export async function guideAsk(ctx: AppContext, p: Principal, book: GuideBook, path?: string): Promise<GuideAsk> {
  const [place, away] = await Promise.all([readerPlace(ctx.dbRead, p, book.key), awayPages(ctx.dbRead, p.orgId, book.key)]);
  return { book, place, away, ...(path ? { path } : {}) };
}

/** The features a guide's pages are read against: the release's own for Vantage's guide, else those of the program its space serves. */
export async function guideFeatures(ctx: AppContext, p: Principal, book: GuideBook): Promise<CoveredFeature[] | undefined> {
  if (book.key === SHIPPED_KEY) return shippedCovered();
  const ws = (await memberWorkspaces(ctx.db, p)).find((w) => w.slug === book.address.split('/')[0]);
  return ws ? coveredFeatures(ctx, p, ws) : undefined;
}

/** A page's keys as links for this reader; a page with none asks nothing. */
async function linksIn(ctx: AppContext, p: Principal, text: string): Promise<KeyLinks | undefined> {
  const keys = keysOf(text);
  return keys.length ? linksFor(ctx, p, keys) : undefined;
}

/** The guide's home, or one of its pages; undefined for a page it does not have. */
export async function guideView(ctx: AppContext, p: Principal, book: GuideBook, name?: string, path?: string): Promise<GuideView | undefined> {
  const ask = await guideAsk(ctx, p, book, path);
  if (name === undefined) return guideTree(ask);
  const page = pageNamed(book, name)?.id;
  if (!page || ask.away.has(page)) return undefined;
  const tree = guideTree(ask, page);
  const [features, links] = await Promise.all([guideFeatures(ctx, p, book), linksIn(ctx, p, book.pages.get(page)!.text)]);
  const health = features ? pageOf(await healthOf(ctx, p, book, features, timeZone()), page) : undefined;
  const view = guidePageView(ask, tree, page, health, links);
  return view ? { ...tree, page: view } : undefined;
}
