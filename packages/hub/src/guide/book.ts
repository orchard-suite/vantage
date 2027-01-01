/**
 * A guide as the hub reads it: its pages in order, its paths, and each
 * page's text, from a document's text and files. Vantage's own ships in
 * each release (shipped.ts); a program's is a document of its space. Both
 * are one shape, so every page, answer, and count here serves both.
 */
import type { GuideDefinition, Model } from '@vantage/model';
import { guidePages, quizOf, type QuizQuestion, type QuizWord } from '@vantage/model';
import { docText, isHtmlSlide, MapAssetSource, rawText, slidePage, type AssetSource } from '@vantage/render';
import { loadStored } from '../documents/model.ts';

export interface GuidePage {
  readonly id: string;
  readonly title: string;
  /** What it is about, in a sentence or two. */
  readonly line: string;
  readonly text: string;
  readonly features: readonly string[];
  /** The questions it asks, with their answers: never part of what a reader is sent. */
  readonly questions: readonly QuizQuestion[];
  /** The words it teaches, and what each means. */
  readonly words: readonly QuizWord[];
}

export interface GuideBook {
  /** The guide's own key, which marks and reading places are kept under: `help`, or a document's id. */
  readonly key: string;
  /** Where an agent reads it: `help`, or `space/document`. */
  readonly address: string;
  /** Where its pages are: `/guide`, or `/w/space/document`. */
  readonly href: string;
  readonly name: string;
  /** Moves whenever any of its words may have. */
  readonly version: string;
  readonly guide: GuideDefinition;
  readonly pages: ReadonlyMap<string, GuidePage>;
  /** The page that answers each old name: what it was called, a page folded into it, or a part that moved to it, as `page#part`. */
  readonly was: ReadonlyMap<string, string>;
  readonly model: Model;
  /** The document's own text, which holds the evidence its pages cite. */
  readonly yaml: string;
  readonly assets: AssetSource;
  /** The guide as its authors keep it, when this one leaves out what its reader may not read. What the hub notes of a page is noted of this one. */
  readonly whole?: GuideBook;
}

export type GuideSource = Pick<GuideBook, 'key' | 'address' | 'href' | 'version'> & {
  readonly yaml: string;
  readonly files: Readonly<Record<string, Uint8Array>>;
  /** Where a reader fetches a file, by its path; one not named is drawn inline. */
  readonly hrefs?: Readonly<Record<string, string>>;
};

/** The guide a document's text holds; undefined when it is no guide, or does not load. */
export function guideBook(s: GuideSource): GuideBook | undefined {
  const model = loadStored(s.yaml).model;
  if (!model?.guide) return undefined;
  const assets = new MapAssetSource(s.files, s.hrefs);
  const pages = new Map<string, GuidePage>();
  const was = new Map<string, string>();
  for (const v of model.views) {
    if (v.kind !== 'doc') continue;
    const { questions, words } = quizOf(rawText(v, assets) ?? '');
    pages.set(v.id, { id: v.id, title: v.title, line: v.line ?? '', text: docText(v, assets) ?? '', features: v.features ?? [], questions, words });
    for (const old of v.was ?? []) was.set(old, v.id);
  }
  return { key: s.key, address: s.address, href: s.href, name: model.title, version: s.version, guide: model.guide, pages, was, model, yaml: s.yaml, assets };
}

/** A file a guide's page fetches by its address: a film, a picture, or a slide as the one page that carries all it draws. */
export function guideFile(b: Pick<GuideBook, 'assets'>, path: string): Uint8Array | undefined {
  if (!b.assets.href?.(path)) return undefined;
  if (!isHtmlSlide(path)) return b.assets.read(path);
  const page = slidePage(path, (p) => b.assets.read(p));
  return page === undefined ? undefined : new TextEncoder().encode(page);
}

/** The address of a guide's page, and of a part of it. */
export function guideHref(b: Pick<GuideBook, 'href' | 'key'>, page?: string, part?: string): string {
  const at = page === undefined ? b.href : b.href === SHIPPED_HREF || b.href === ORG_HREF ? `${b.href}/${encodeURIComponent(page)}` : `${b.href}?view=${encodeURIComponent(page)}`;
  return part ? `${at}#${encodeURIComponent(part)}` : at;
}
export const SHIPPED_HREF = '/guide';
/** Where the organization's own pages are, inside Vantage's guide. */
export const ORG_HREF = `${SHIPPED_HREF}/at`;

/** A page by the name an address gives it, which may be one it had before. */
export const pageNamed = (b: Pick<GuideBook, 'pages' | 'was'>, name: string): GuidePage | undefined => b.pages.get(name) ?? b.pages.get(b.was.get(name) ?? '');

/** Where a place someone named, `page` or `page#part`, is now. */
export function placeNow(b: Pick<GuideBook, 'was'>, place: string): { readonly page: string; readonly part?: string } {
  const [page, part] = place.split('#') as [string, string?];
  return { page: b.was.get(place) ?? b.was.get(page) ?? page, ...(part ? { part } : {}) };
}

/** Where each part that left a page is now, by the part's old name. */
export const movedFrom = (b: Pick<GuideBook, 'was' | 'href' | 'key'>, page: string): Readonly<Record<string, string>> =>
  Object.fromEntries([...b.was].flatMap(([old, now]) => (old.startsWith(`${page}#`) ? [[old.slice(page.length + 1), guideHref(b, now, old.slice(page.length + 1))]] : [])));

/** A page's number in the whole guide. */
export function pageNumber(b: Pick<GuideBook, 'guide'>, page: string): number | undefined {
  const at = guidePages(b.guide).indexOf(page);
  return at < 0 ? undefined : at + 1;
}

/** A page's Markdown with each link to another page of the guide a web address, so an answer that carries a line of it carries a link that works. */
export function withLinks(b: GuideBook, page: string, text: string, origin = ''): string {
  return text.replace(/\]\((?:view:([A-Za-z0-9_.-]+))?(#[A-Za-z0-9_.:-]+)?\)/g, (all, view: string | undefined, part: string | undefined) => {
    if (!view && !part) return all;
    return `](${origin}${guideHref(b, view ?? page, part?.slice(1))})`;
  });
}
