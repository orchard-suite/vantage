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
import { orgNotes, orgOnGuide, orgPage } from '../web/guide-org.ts';
import { pageNamed, type GuideBook } from './book.ts';
import { coveredFeatures, healthOf, pageOf, shippedCovered } from './coverage.ts';
import { ORG_GUIDE, orgGuide } from './org.ts';
import { orgSubjects } from './subjects.ts';
import { SHIPPED_KEY, shippedGuide } from './shipped.ts';
import { pageFirsts } from '../badges/progress.ts';
import { pageQuestions, passedQuizzes } from './quiz.ts';
import { awayPages, readerPlace, type CoveredFeature } from './seen.ts';

export async function guideAsk(ctx: AppContext, p: Principal, book: GuideBook, path?: string): Promise<GuideAsk> {
  const [place, away, passed] = await Promise.all([readerPlace(ctx.dbRead, p, book.key), awayPages(ctx.dbRead, p.orgId, book.key), passedQuizzes(ctx.dbRead, p, book)]);
  return { book, place, away, passed, ...(path ? { path } : {}) };
}

/** The features a guide's pages are read against: the release's own for Vantage's guide, else those of the program its space serves. */
export async function guideFeatures(ctx: AppContext, p: Principal, book: GuideBook): Promise<CoveredFeature[] | undefined> {
  if (book.key === SHIPPED_KEY) return shippedCovered();
  if (book.address === ORG_GUIDE) return orgSubjects(ctx, p.orgId);
  const ws = (await memberWorkspaces(ctx.db, p)).find((w) => w.slug === book.address.split('/')[0]);
  return ws ? coveredFeatures(ctx, p, ws, book) : undefined;
}

/** A page's keys as links for this reader; a page with none asks nothing. */
async function linksIn(ctx: AppContext, p: Principal, text: string): Promise<KeyLinks | undefined> {
  const keys = keysOf(text);
  return keys.length ? linksFor(ctx, p, keys) : undefined;
}

/** The guide's home, or one of its pages, with what the reader's organization added to Vantage's own; undefined for a page it does not have. */
export async function guideView(ctx: AppContext, p: Principal, book: GuideBook, name?: string, path?: string, quiz?: string): Promise<GuideView | undefined> {
  const [ask, own] = await Promise.all([guideAsk(ctx, p, book, path), book.key === SHIPPED_KEY ? orgGuide(ctx, p) : undefined]);
  const org = own ? { org: await orgOnGuide(ctx, p, own) } : {};
  if (name === undefined) {
    const tree = guideTree(ask);
    const open = quiz === undefined ? undefined : tree.quizzes.find((q) => q.id === quiz);
    return { ...tree, ...org, ...(open ? { quiz: open } : {}) };
  }
  const page = pageNamed(book, name)?.id;
  if (!page || ask.away.has(page)) return undefined;
  const tree = { ...guideTree(ask, page), ...org };
  const [features, links, notes, check, firsts] = await Promise.all([guideFeatures(ctx, p, book), linksIn(ctx, p, book.pages.get(page)!.text), own ? orgNotes(ctx, p, own, page) : [], pageQuestions(ctx.dbRead, p, book, page), book.key === SHIPPED_KEY ? pageFirsts(ctx.dbRead, p, page) : []]);
  const health = features ? pageOf(await healthOf(ctx, p, book, features, timeZone()), page) : undefined;
  const view = guidePageView({ ...ask, notes }, tree, page, health, links);
  return view ? { ...tree, page: { ...view, ...(check ? { check } : {}), ...(firsts.length ? { firsts } : {}) } } : undefined;
}

/** One page of the organization's own, beside the tree of Vantage's guide; undefined for one this reader does not have. */
export async function orgPageView(ctx: AppContext, p: Principal, name: string): Promise<GuideView | undefined> {
  const [ask, own] = await Promise.all([guideAsk(ctx, p, shippedGuide()), orgGuide(ctx, p)]);
  if (!own) return undefined;
  const org = await orgOnGuide(ctx, p, own);
  const page = await orgPage(ctx, p, own, org, name);
  return page && { ...guideTree(ask), tries: [], org, page };
}
