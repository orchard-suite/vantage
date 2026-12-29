/**
 * A guide's pages as the app draws them: its home, a chapter, and a
 * look-up page, each with the tree beside it, the reader's own place, and
 * whether the page may be out of date. The same shape is Vantage's guide
 * and any program's. A page's Markdown is cut into blocks where a film, a
 * deck, or a diagram stands on a line of its own, so each is drawn by the
 * part made for it and the words between stay the page's own.
 */
import { guideRoute, guideRoutes, chaptersOf, type KeyLinks, type ResolvedDocView } from '@vantage/model';
import { figureOf, layoutView } from '@vantage/layout';
import { docPage, drawDeck, isFilm, renderSvg, stillOf, type DocPage } from '@vantage/render';
import { guideHref, taughtIn, type GuideBook, type GuidePage } from '../guide/book.ts';
import type { PageHealth } from '../guide/coverage.ts';
import { looksOf, type ReaderPlace } from '../guide/seen.ts';

export interface GuideLink {
  readonly id: string;
  readonly title: string;
  readonly href: string;
}
export interface GuideChapterLink extends GuideLink {
  /** Its number on the reader's path. */
  readonly no: number;
  readonly read?: true;
}
export interface GuidePartView {
  readonly name: string;
  readonly line?: string;
  readonly chapters: readonly GuideChapterLink[];
}

/** One slide: drawn, or for a slide written as HTML the address of its page, which the reader's own browser shows. */
export interface GuideSlide {
  readonly title: string;
  readonly svg?: string;
  readonly src?: string;
}

export type GuideBlock =
  | { readonly kind: 'html'; readonly html: string }
  | { readonly kind: 'picture'; readonly src: string; readonly says: string; /** Its size as it reads, so the page keeps its place before it loads. */ readonly width?: number; readonly height?: number }
  | { readonly kind: 'film'; readonly src: string; readonly still?: string; readonly says: string; readonly seconds?: number }
  | { readonly kind: 'deck'; readonly title: string; readonly slides: readonly GuideSlide[] }
  | { readonly kind: 'diagram'; readonly light: string; readonly dark: string; readonly says: string };

export interface GuidePageView {
  readonly id: string;
  readonly kind: 'chapter' | 'lookup';
  readonly title: string;
  readonly line: string;
  readonly kicker: string;
  /** Its number on the reader's path, for a chapter on it. */
  readonly no?: number;
  readonly know?: { readonly before: string; readonly after: string };
  /** The chapter that teaches it step by step, for a look-up page. */
  readonly teach?: { readonly href: string; readonly text: string };
  readonly blocks: readonly GuideBlock[];
  readonly toc: readonly { readonly id: string; readonly title: string }[];
  /** The look-up pages it leans on, or the chapters that teach it. */
  readonly beside: readonly GuideLink[];
  readonly prev?: GuideLink;
  readonly next?: GuideLink;
  /** Whether it may be out of date, and why; none where nothing can say. */
  readonly state?: 'right' | 'maybe';
  readonly says?: string;
}

export interface GuideView {
  readonly address: string;
  readonly name: string;
  readonly href: string;
  readonly line: string;
  readonly paths: readonly { readonly id: string; readonly name: string }[];
  readonly path: string;
  readonly parts: readonly GuidePartView[];
  /** The first chapter of the path the reader has not read. */
  readonly at?: string;
  readonly shelf: readonly { readonly name: string; readonly pages: readonly GuideLink[] }[];
  readonly page?: GuidePageView;
}

export interface GuideAsk {
  readonly book: GuideBook;
  readonly place: ReaderPlace;
  readonly away: ReadonlySet<string>;
  /** A path the address asked for, over the reader's own. */
  readonly path?: string | undefined;
}

const linkTo = (b: GuideBook, p: Pick<GuidePage, 'id' | 'title'>, part?: string): GuideLink => ({ id: p.id, title: p.title, href: guideHref(b, p.id, part) });

/** The tree every page of a guide sits beside, for this reader. */
export function guideTree(a: GuideAsk): Omit<GuideView, 'page'> {
  const { book } = a;
  const route = guideRoute(book.guide, a.path ?? a.place.path);
  const read = new Set(a.place.read);
  let no = 0;
  const parts = route.parts.flatMap((part): GuidePartView[] => {
    const chapters = part.chapters.flatMap((id): GuideChapterLink[] => {
      const p = book.pages.get(id);
      if (!p || a.away.has(id)) return [];
      no++;
      return [{ ...linkTo(book, p), no, ...(read.has(id) ? { read: true as const } : {}) }];
    });
    return chapters.length ? [{ name: part.name, ...(part.line ? { line: part.line } : {}), chapters }] : [];
  });
  const at = parts.flatMap((p) => p.chapters).find((c) => !c.read)?.id;
  const shelf = (book.guide.shelf ?? []).flatMap((s) => {
    const pages = s.pages.flatMap((id) => (book.pages.has(id) && !a.away.has(id) ? [linkTo(book, book.pages.get(id)!)] : []));
    return pages.length ? [{ name: s.name, pages }] : [];
  });
  return { address: book.address, name: book.name, href: book.href, line: book.guide.line ?? '', paths: guideRoutes(book.guide).map((r) => ({ id: r.id, name: r.name })), path: route.id, parts, ...(at ? { at } : {}), shelf };
}

/** A chapter as any page names it: its number on the reader's path, else its title alone. */
export function chapterWords(tree: Pick<GuideView, 'parts'>, id: string, title: string): string {
  const no = tree.parts.flatMap((p) => p.chapters).find((c) => c.id === id)?.no;
  return no ? `Chapter ${no}. ${title}` : title;
}

const PICTURE = /^<p>\s*<img class="v-file" src="([^"]*)" alt="([^"]*)" data-file="([^"]*)"/;
const ALONE = /<p>\s*<img class="v-file"[^>]*>\s*<\/p>|<p>\s*<span class="v-(film|fig)" data-(?:film|view)="([^"]*)"(?: data-target="[^"]*")?(?: data-caption="([^"]*)")?>[\s\S]*?<\/span>\s*<\/p>/g;
const plain = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** The page's HTML with each link to another page of the guide going to that page. */
function linked(b: GuideBook, id: string, html: string): string {
  return html.replace(/<a class="v-go" data-view="([^"]*)"(?: data-target="([^"]*)")? href="[^"]*">/g, (_all, view: string, part: string | undefined) => `<a href="${guideHref(b, plain(view), part ? plain(part) : undefined)}"${view === id ? '' : ' class="g-go"'}>`);
}

const text = (html: string): string => plain(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
/** A part's name as its anchor: "Done when" is `done-when`. */
export const partId = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const PARTS = /<table[^>]*>\s*<thead>\s*<tr>\s*<th[^>]*>\s*Part\s*<\/th>[\s\S]*?<\/table>/g;
const ROW = /<tr>\s*<td([^>]*)>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/g;

/** The table of a page's parts, each row an anchor, so a link and a question mark name one part. */
const anchored = (html: string): string => html.replace(PARTS, (table) => table.replace(ROW, (row: string, _a: string, name: string) => row.replace('<tr>', `<tr id="${partId(text(name))}">`)));

function figure(b: GuideBook, id: string, says: string, links: KeyLinks | undefined): GuideBlock | undefined {
  const view = b.model.views.find((v) => v.id === id);
  if (!view) return undefined;
  const res = { assets: b.assets, ...(links ? { keys: links } : {}) };
  if (view.kind === 'deck') {
    const slides = { get: () => undefined, page: (path: string) => b.assets.href?.(path) };
    const drawn = drawDeck(b.model, view, { ...res, slides, theme: 'light' });
    return drawn ? { kind: 'deck', title: view.title, slides: drawn.slides.map((s) => ({ title: s.title, ...(s.live ? { src: s.live.src } : { svg: s.svg }) })) } : undefined;
  }
  if (view.kind === 'doc') return undefined;
  const layout = figureOf(layoutView(b.model, view));
  const draw = (theme: 'light' | 'dark'): string => renderSvg(layout, { theme, ...res, background: false });
  return { kind: 'diagram', light: draw('light'), dark: draw('dark'), says };
}

/** A page cut into what draws it. */
export function guideBlocks(b: GuideBook, page: GuidePage, drawn: DocPage, links: KeyLinks | undefined): GuideBlock[] {
  const out: GuideBlock[] = [];
  const html = anchored(linked(b, page.id, drawn.html));
  const looks = looksOf(b);
  const words = (s: string): void => void (s.trim() && out.push({ kind: 'html', html: s }));
  let from = 0;
  for (const m of html.matchAll(ALONE)) {
    const picture = PICTURE.exec(m[0]);
    if (picture) {
      const look = looks[plain(picture[3]!)];
      words(html.slice(from, m.index));
      out.push({ kind: 'picture', src: plain(picture[1]!), says: plain(picture[2]!), ...(look?.width && look.height ? { width: look.width, height: look.height } : {}) });
      from = m.index + m[0].length;
      continue;
    }
    const what = plain(m[2]!);
    const alt = m[1] === 'film' ? plain(/aria-label="([^"]*)"/.exec(m[0])?.[1] ?? '') : plain(m[3] ?? '');
    const src = m[1] === 'film' ? b.assets.href?.(what) : undefined;
    const still = m[1] === 'film' ? b.assets.href?.(stillOf(what)) : undefined;
    const seconds = looks[what]?.seconds;
    const block: GuideBlock | undefined = m[1] === 'film' ? (src ? { kind: 'film', src, ...(still ? { still } : {}), says: alt, ...(seconds ? { seconds } : {}) } : undefined) : figure(b, what, alt, links);
    // A film that is not made yet is left out; anything else that draws nothing keeps its words.
    if (!block && m[1] !== 'film') continue;
    words(html.slice(from, m.index));
    if (block) out.push(block);
    from = m.index + m[0].length;
  }
  words(html.slice(from));
  return out;
}

/** The chapters that teach a look-up page: those on the reader's path, or every one when the path has none. */
function taughtFor(a: GuideAsk, tree: Omit<GuideView, 'page'>, id: string): GuidePage[] {
  const all = taughtIn(a.book, id).filter((c) => !a.away.has(c.id));
  const on = new Set(tree.parts.flatMap((p) => p.chapters.map((c) => c.id)));
  const mine = all.filter((c) => on.has(c.id));
  return mine.length ? mine : all;
}

/** One page of a guide, whole. */
export function guidePageView(a: GuideAsk, tree: Omit<GuideView, 'page'>, id: string, health: PageHealth | undefined, links?: KeyLinks): GuidePageView | undefined {
  const { book } = a;
  const page = book.pages.get(id);
  const view = book.model.views.find((v): v is ResolvedDocView => v.id === id && v.kind === 'doc');
  if (!page || !view || a.away.has(id)) return undefined;
  const drawn = docPage(view, book.assets, true, undefined, links);
  if (!drawn) return undefined;
  const blocks = guideBlocks(book, page, drawn, links);
  const first = blocks[0];
  const lead = first?.kind === 'film' ? [{ id: 'watch', title: 'Watch it' }] : first?.kind === 'deck' ? [{ id: 'watch', title: first.title }] : [];
  const toc = [...lead, ...drawn.headings.filter((h) => h.level === 2).map((h) => ({ id: h.id, title: h.text }))];
  const order = tree.parts.flatMap((p) => p.chapters);
  const at = order.findIndex((c) => c.id === id);
  const state = health ? { state: health.state, ...(health.says ? { says: health.says } : {}) } : {};
  const base = { id, title: page.title, line: page.line, blocks, toc, ...state };
  if (page.chapter) {
    // A chapter off the reader's path is still read; it stands in the part of the book that holds it.
    const part = tree.parts.find((p) => p.chapters.some((c) => c.id === id))?.name ?? guideRoutes(book.guide).flatMap((r) => r.parts).find((p) => p.chapters.includes(id))?.name ?? '';
    const uses = (page.chapter.uses ?? []).flatMap((u) => (book.pages.has(u) && !a.away.has(u) ? [linkTo(book, book.pages.get(u)!)] : []));
    const no = order[at]?.no;
    return { ...base, kind: 'chapter', kicker: `${no ? `Chapter ${no}. ` : ''}${part}`, ...(no ? { no } : {}), know: { before: page.chapter.before, after: page.chapter.after }, beside: uses, ...(at > 0 ? { prev: order[at - 1]! } : {}), ...(at >= 0 && order[at + 1] ? { next: order[at + 1]! } : {}) };
  }
  const taught = taughtFor(a, tree, id);
  // The chapter that is most about it comes first in its own uses.
  const best = taught.findLast((c) => c.chapter?.uses?.[0] === id) ?? taught[taught.length - 1];
  return {
    ...base,
    kind: 'lookup',
    kicker: tree.shelf.find((s) => s.pages.some((p) => p.id === id))?.name ?? '',
    ...(best ? { teach: { href: guideHref(book, best.id), text: chapterWords(tree, best.id, best.title) } } : {}),
    beside: taught.map((c) => ({ id: c.id, title: chapterWords(tree, c.id, c.title), href: guideHref(book, c.id) })),
  };
}

/** What the help beside a page says: a look-up page's line, its film, the chapters that teach it, and each of its parts. */
export interface GuideHelp {
  readonly address: string;
  readonly id: string;
  readonly title: string;
  readonly line: string;
  readonly href: string;
  readonly film?: Extract<GuideBlock, { readonly kind: 'film' }>;
  readonly learn: readonly { readonly title: string; readonly href: string; readonly no?: number }[];
  readonly parts: readonly { readonly id: string; readonly title: string; readonly href: string; /** Its first paragraph, as HTML. */ readonly says: string }[];
}

/** Each part a page names: a row of its table of parts, then each heading that is not the table's own, with its first paragraph. */
export function partsOf(p: Pick<GuidePageView, 'blocks'>): { readonly id: string; readonly title: string; readonly says: string }[] {
  const html = p.blocks.flatMap((b) => (b.kind === 'html' ? [b.html] : [])).join('');
  const rows = [...html.matchAll(PARTS)].flatMap((t) => [...t[0].matchAll(/<tr id="([^"]+)">\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/g)].map((r) => ({ id: plain(r[1]!), title: text(r[2]!), says: `<p>${r[3]!}</p>` })));
  const heads = [...html.matchAll(/<h([23]) [^>]*data-anchor="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>([\s\S]*?)(?=<h[23] |$)/g)].flatMap((m) => {
    const says = /<p>[\s\S]*?<\/p>/.exec(m[4]!)?.[0];
    return says && !/^\s*<div class="v-table">/.test(m[4]!) ? [{ id: plain(m[2]!), title: text(m[3]!), says }] : [];
  });
  return [...rows, ...heads];
}

/** The help of one page, from the same words the page is. */
export function guideHelp(a: GuideAsk, id: string): GuideHelp | undefined {
  const { book } = a;
  const tree = guideTree(a);
  const p = guidePageView(a, tree, id, undefined);
  if (!p) return undefined;
  const film = (page: GuidePageView | undefined): Extract<GuideBlock, { kind: 'film' }> | undefined => page?.blocks.find((b): b is Extract<GuideBlock, { kind: 'film' }> => b.kind === 'film');
  const taught = taughtFor(a, tree, id);
  let shown = film(p);
  for (const c of taught) shown ??= filmOf(book, c);
  const parts = partsOf(p).map((x) => ({ ...x, href: guideHref(book, id, x.id) }));
  const numbers = new Map(tree.parts.flatMap((x) => x.chapters).map((c) => [c.id, c.no]));
  return { address: book.address, id, title: p.title, line: p.line, href: guideHref(book, id), ...(shown ? { film: shown } : {}), learn: taught.map((c) => ({ title: c.title, href: guideHref(book, c.id), ...(numbers.has(c.id) ? { no: numbers.get(c.id)! } : {}) })), parts };
}

/** The first film of a page, without drawing the page. */
function filmOf(b: GuideBook, page: GuidePage): Extract<GuideBlock, { kind: 'film' }> | undefined {
  for (const m of page.text.matchAll(/!\[([^\]\n]*)\]\(([^)\s]+)\)/g)) {
    const src = isFilm(m[2]!) ? b.assets.href?.(m[2]!) : undefined;
    if (!src) continue;
    const still = b.assets.href?.(stillOf(m[2]!));
    const seconds = looksOf(b)[m[2]!]?.seconds;
    return { kind: 'film', src, ...(still ? { still } : {}), says: m[1]!, ...(seconds ? { seconds } : {}) };
  }
  return undefined;
}

/** The chapters a reader must read to have read the whole path. */
export const pathChapters = (b: GuideBook, path: string | undefined): string[] => chaptersOf(guideRoute(b.guide, path));
