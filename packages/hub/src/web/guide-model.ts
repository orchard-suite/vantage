/**
 * A guide's pages as the app draws them: its home, and each page with the
 * tree beside it, the reader's own place, and whether the page may be out
 * of date. The same shape is Vantage's guide and any program's. A page's
 * Markdown is cut into blocks where a film, a deck, or a diagram stands on
 * a line of its own, and at the line that ends the basics, so each is drawn
 * by the part made for it and the words between stay the page's own. A
 * picture stays among the words, so a step keeps the picture that shows it.
 */
import { guidePages, guideRoute, guideRoutes, pagesOf, type GuideReference, type KeyLinks, type ResolvedDocView } from '@vantage/model';
import { figureOf, layoutView } from '@vantage/layout';
import { docPage, drawDeck, renderSvg, stillOf, type DocPage } from '@vantage/render';
import { guideHref, type GuideBook, type GuidePage } from '../guide/book.ts';
import type { PageHealth } from '../guide/coverage.ts';
import { looksOf, type ReaderPlace } from '../guide/seen.ts';

export interface GuideLink {
  readonly id: string;
  readonly title: string;
  readonly href: string;
}
export interface GuidePageLink extends GuideLink {
  /** Its number on the reader's path. */
  readonly no: number;
  /** The reader read its basics. */
  readonly read?: true;
}
export interface GuidePartView {
  readonly name: string;
  readonly line?: string;
  readonly pages: readonly GuidePageLink[];
}

/** One slide: drawn, or for a slide written as HTML the address of its page, which the reader's own browser shows. */
export interface GuideSlide {
  readonly title: string;
  readonly svg?: string;
  readonly src?: string;
}

export type GuideBlock =
  | { readonly kind: 'html'; readonly html: string }
  | { readonly kind: 'film'; readonly src: string; readonly still?: string; readonly says: string; readonly seconds?: number }
  | { readonly kind: 'deck'; readonly title: string; readonly slides: readonly GuideSlide[] }
  | { readonly kind: 'diagram'; readonly light: string; readonly dark: string; readonly says: string }
  /** The basics end here, and every detail follows. */
  | { readonly kind: 'basics' };

export interface GuidePageView {
  readonly id: string;
  readonly title: string;
  readonly line: string;
  /** The part of the guide it is in. */
  readonly kicker: string;
  /** Its number on the reader's path. */
  readonly no?: number;
  readonly blocks: readonly GuideBlock[];
  /** Its sections; `deep` for one past the basics. */
  readonly toc: readonly { readonly id: string; readonly title: string; readonly deep?: true }[];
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
  /** The pages of the reader's path, in order; the whole guide while they read a page off it. */
  readonly parts: readonly GuidePartView[];
  /** The first page of the path whose basics the reader has not read. */
  readonly at?: string;
  /** Pages to look things up on, at the foot of the home. */
  readonly reference: readonly GuideReference[];
  /** Every page of the guide, for finding one by its name. */
  readonly all: readonly GuideLink[];
  readonly page?: GuidePageView;
}

export interface GuideAsk {
  readonly book: GuideBook;
  readonly place: ReaderPlace;
  readonly away: ReadonlySet<string>;
  /** A path the address asked for, over the reader's own. */
  readonly path?: string | undefined;
}

const linkTo = (b: GuideBook, p: Pick<GuidePage, 'id' | 'title'>): GuideLink => ({ id: p.id, title: p.title, href: guideHref(b, p.id) });

/** The tree every page of a guide sits beside, for this reader. */
export function guideTree(a: GuideAsk, page?: string): Omit<GuideView, 'page'> {
  const { book } = a;
  const route = guideRoute(book.guide, a.path ?? a.place.path);
  const read = new Set(a.place.read);
  const shown = (id: string): GuidePage[] => (book.pages.has(id) && !a.away.has(id) ? [book.pages.get(id)!] : []);
  let no = 0;
  const parts = (page === undefined || pagesOf(route).includes(page) ? route.parts : book.guide.parts).flatMap((part): GuidePartView[] => {
    const pages = part.pages.flatMap(shown).map((p): GuidePageLink => ({ ...linkTo(book, p), no: ++no, ...(read.has(p.id) ? { read: true as const } : {}) }));
    return pages.length ? [{ name: part.name, ...(part.line ? { line: part.line } : {}), pages }] : [];
  });
  const at = parts.flatMap((p) => p.pages).find((p) => !p.read)?.id;
  return { address: book.address, name: book.name, href: book.href, line: book.guide.line ?? '', paths: guideRoutes(book.guide).map((r) => ({ id: r.id, name: r.name })), path: route.id, parts, ...(at ? { at } : {}), reference: book.guide.reference ?? [], all: guidePages(book.guide).flatMap(shown).map((p) => linkTo(book, p)) };
}

const PICTURE = /<p>\s*<img class="v-file" src="([^"]*)" alt="([^"]*)" data-file="([^"]*)"[^>]*>\s*<\/p>/g;
const ALONE = /<hr\s*\/?>|<p>\s*<span class="v-(film|fig)" data-(?:film|view)="([^"]*)"(?: data-target="[^"]*")?(?: data-caption="([^"]*)")?>[\s\S]*?<\/span>\s*<\/p>/g;
const plain = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** The page's HTML with each link to another page of the guide going to that page. */
function linked(b: GuideBook, id: string, html: string): string {
  return html.replace(/<a class="v-go" data-view="([^"]*)"(?: data-target="([^"]*)")? href="[^"]*">/g, (_all, view: string, part: string | undefined) => `<a href="${guideHref(b, plain(view), part ? plain(part) : undefined)}"${view === id ? '' : ' class="g-go"'}>`);
}

const text = (html: string): string => plain(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
/** Each picture of a screen as the link its large view opens from, at the size it reads, so the page keeps its place before it loads. */
function pictured(b: GuideBook, html: string): string {
  const looks = looksOf(b);
  return html.replace(PICTURE, (_all, src: string, alt: string, file: string) => {
    const look = looks[plain(file)];
    return `<a class="g-pic" href="${src}" title="See it large"><img src="${src}" alt="${alt}" loading="lazy" decoding="async"${look?.width && look.height ? ` width="${look.width}" height="${look.height}"` : ''}></a>`;
  });
}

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
  const html = pictured(b, linked(b, page.id, drawn.html));
  const looks = looksOf(b);
  const words = (s: string): void => void (s.trim() && out.push({ kind: 'html', html: s }));
  let from = 0;
  for (const m of html.matchAll(ALONE)) {
    let block: GuideBlock | undefined;
    if (!m[1]) {
      // Only the first line ends the basics; another is a line.
      if (out.some((x) => x.kind === 'basics')) continue;
      block = { kind: 'basics' };
    } else {
      const what = plain(m[2]!);
      const alt = m[1] === 'film' ? plain(/aria-label="([^"]*)"/.exec(m[0])?.[1] ?? '') : plain(m[3] ?? '');
      const src = m[1] === 'film' ? b.assets.href?.(what) : undefined;
      const still = m[1] === 'film' ? b.assets.href?.(stillOf(what)) : undefined;
      const seconds = looks[what]?.seconds;
      block = m[1] === 'film' ? (src ? { kind: 'film', src, ...(still ? { still } : {}), says: alt, ...(seconds ? { seconds } : {}) } : undefined) : figure(b, what, alt, links);
      // A film that is not made yet is left out; anything else that draws nothing keeps its words.
      if (!block && m[1] !== 'film') continue;
    }
    words(html.slice(from, m.index));
    if (block) out.push(block);
    from = m.index + m[0].length;
  }
  words(html.slice(from));
  return out;
}

const HEAD = /<h([23]) [^>]*data-anchor="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g;

/** One page of a guide, whole. */
export function guidePageView(a: GuideAsk, tree: Omit<GuideView, 'page'>, id: string, health: PageHealth | undefined, links?: KeyLinks): GuidePageView | undefined {
  const { book } = a;
  const page = book.pages.get(id);
  const view = book.model.views.find((v): v is ResolvedDocView => v.id === id && v.kind === 'doc');
  if (!page || !view || a.away.has(id)) return undefined;
  const drawn = docPage(view, book.assets, true, undefined, links);
  if (!drawn) return undefined;
  const blocks = guideBlocks(book, page, drawn, links);
  const end = blocks.findIndex((b) => b.kind === 'basics');
  const deep = new Set(blocks.slice(end < 0 ? blocks.length : end).flatMap((b) => (b.kind === 'html' ? [...b.html.matchAll(HEAD)].map((m) => plain(m[2]!)) : [])));
  const toc = drawn.headings.filter((h) => h.level === 2).map((h) => ({ id: h.id, title: h.text, ...(deep.has(h.id) ? { deep: true as const } : {}) }));
  const order = tree.parts.flatMap((p) => p.pages);
  const at = order.findIndex((p) => p.id === id);
  return {
    id,
    title: page.title,
    line: page.line,
    kicker: tree.parts.find((p) => p.pages.some((x) => x.id === id))?.name ?? '',
    ...(at >= 0 ? { no: order[at]!.no } : {}),
    blocks,
    toc,
    ...(at > 0 ? { prev: order[at - 1]! } : {}),
    ...(at >= 0 && order[at + 1] ? { next: order[at + 1]! } : {}),
    ...(health ? { state: health.state, ...(health.says ? { says: health.says } : {}) } : {}),
  };
}

/** What the help beside a page of the app says: the page's line, its film, and each of its sections. */
export interface GuideHelp {
  readonly address: string;
  readonly id: string;
  readonly title: string;
  readonly line: string;
  readonly href: string;
  readonly film?: Extract<GuideBlock, { readonly kind: 'film' }>;
  readonly parts: readonly { readonly id: string; readonly title: string; readonly href: string; /** Its first words, as HTML. */ readonly says: string; /** A part of the section before it. */ readonly sub?: true }[];
}

/** Each section a page has, with the first words that explain it: a paragraph, else its steps or its table. */
export function partsOf(p: Pick<GuidePageView, 'blocks'>): { readonly id: string; readonly title: string; readonly says: string; readonly sub?: true }[] {
  const html = p.blocks.flatMap((b) => (b.kind === 'html' ? [b.html] : [])).join('').replace(/<a class="g-pic"[\s\S]*?<\/a>/g, '');
  const heads = [...html.matchAll(HEAD)];
  return heads.flatMap((m, i) => {
    const under = html.slice(m.index + m[0].length, heads[i + 1]?.index);
    const says = /^\s*(<p>[\s\S]*?<\/p>|<ol[\s\S]*?<\/ol>|<ul[\s\S]*?<\/ul>|<div class="v-table">[\s\S]*?<\/table>\s*<\/div>)/.exec(under)?.[1];
    return says ? [{ id: plain(m[2]!), title: text(m[3]!), says, ...(m[1] === '3' ? { sub: true as const } : {}) }] : [];
  });
}

/** The help of one page, from the same words the page is. */
export function guideHelp(a: GuideAsk, id: string): GuideHelp | undefined {
  const { book } = a;
  const p = guidePageView(a, guideTree(a, id), id, undefined);
  if (!p) return undefined;
  const film = p.blocks.find((b): b is Extract<GuideBlock, { kind: 'film' }> => b.kind === 'film');
  return { address: book.address, id, title: p.title, line: p.line, href: guideHref(book, id), ...(film ? { film } : {}), parts: partsOf(p).map((x) => ({ ...x, href: guideHref(book, id, x.id) })) };
}
