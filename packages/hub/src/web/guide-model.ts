/**
 * A guide's pages as the app draws them: its home, and each page with the
 * tree beside it, the reader's own place, and whether the page may be out
 * of date. The same shape is Vantage's guide and any program's. What a
 * page shows between its title and its foot is guide-blocks.ts.
 */
import { GUIDE_ART, guidePages, guideRoute, guideRoutes, pagesOf, type GuideArt, type GuidePart, type GuideReference, type KeyLinks, type ResolvedDocView } from '@vantage/model';
import { docPage } from '@vantage/render';
import { guideHref, movedFrom, type GuideBook, type GuidePage } from '../guide/book.ts';
import type { PageHealth } from '../guide/coverage.ts';
import { quizzesOf, type Asked } from '../guide/quiz.ts';
import type { ReaderPlace } from '../guide/seen.ts';
import { guideBlocks, HEAD, plain, practiceBlock, practicePath, text, type GuideBlock, type NoteOn } from './guide-blocks.ts';
export type { GuideArt } from '@vantage/model';
export type { GuideBlock, GuideSlide } from './guide-blocks.ts';
import type { OrgOnGuide, OrgOnPage } from './guide-org.ts';
import type { FirstRow } from '../badges/progress.ts';
export type { OrgMark, OrgOnGuide, OrgOnPage, OrgSubject } from './guide-org.ts';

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
  /** The drawing it wears. */
  readonly art: GuideArt;
  readonly pages: readonly GuidePageLink[];
}

export interface GuidePageView {
  readonly id: string;
  readonly title: string;
  readonly line: string;
  /** The part of the guide it is in, and the drawing that part wears. */
  readonly kicker: string;
  readonly art?: GuideArt;
  /** Its number on the reader's path. */
  readonly no?: number;
  readonly blocks: readonly GuideBlock[];
  /** Its sections; `deep` for one past the basics. */
  readonly toc: readonly { readonly id: string; readonly title: string; readonly deep?: true }[];
  /** Parts that moved to another page, by the name an old link gives them, each with where it is now. */
  readonly moved?: Readonly<Record<string, string>>;
  readonly prev?: GuideLink;
  /** The page after it: what it is about, and the drawing of its part. */
  readonly next?: GuideLink & { readonly line: string; readonly art: GuideArt };
  /** Whether it may be out of date, and why; none where nothing can say. */
  readonly state?: 'right' | 'maybe';
  readonly says?: string;
  /** What only a page of the organization has. */
  readonly org?: OrgOnPage;
  /** What the page asks its reader, and which of it they have right. */
  readonly check?: { readonly questions: readonly Asked[]; readonly right: readonly string[] };
  /** The quiz of its part, on the part's last page. */
  readonly quiz?: GuideQuiz;
  /** The firsts it teaches, each with whether this reader has it (VAN-5102). */
  readonly firsts?: readonly FirstRow[];
}

/** A quiz of a guide, and whether this reader passed it. */
export interface GuideQuiz {
  readonly id: string;
  readonly title: string;
  readonly href: string;
  readonly passed?: true;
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
  /** The practices the home opens with; none on a page. */
  readonly tries: readonly Practice[];
  /** Pages to look things up on, at the foot of the home. */
  readonly reference: readonly GuideReference[];
  /** Every page of the guide, for finding one by its name. */
  readonly all: readonly GuideLink[];
  /** What the reader's organization added to Vantage's guide. */
  readonly org?: OrgOnGuide;
  readonly page?: GuidePageView;
  /** Its quizzes: one for each part of Vantage's guide, by the part's name. */
  readonly quizzes: readonly GuideQuiz[];
  /** The quiz the address opens. */
  readonly quiz?: GuideQuiz;
}

/** A guide with no page open. */
export type GuideTree = Omit<GuideView, 'page'>;

export type Practice = Extract<GuideBlock, { readonly kind: 'practice' }>;

export interface GuideAsk {
  readonly book: GuideBook;
  readonly place: ReaderPlace;
  readonly away: ReadonlySet<string>;
  /** A path the address asked for, over the reader's own. */
  readonly path?: string | undefined;
  /** The quizzes this reader passed. */
  readonly passed?: ReadonlySet<string>;
  /** What the reader's organization adds to this guide's pages. */
  readonly notes?: readonly NoteOn[] | undefined;
}

/** The drawing a part wears: the one it names, else the one its place in the guide gives it. */
function artOf(b: GuideBook, part: GuidePart): GuideArt {
  const at = b.guide.parts.findIndex((p) => p.name === part.name);
  return part.art ?? b.guide.parts[at]?.art ?? GUIDE_ART[(at < 0 ? part.name.length : at) % GUIDE_ART.length]!;
}

const linkTo = (b: GuideBook, p: Pick<GuidePage, 'id' | 'title'>): GuideLink => ({ id: p.id, title: p.title, href: guideHref(b, p.id) });

/** The tree every page of a guide sits beside, for this reader. */
export function guideTree(a: GuideAsk, page?: string): GuideTree {
  const { book } = a;
  const route = guideRoute(book.guide, a.path ?? a.place.path);
  const read = new Set(a.place.read);
  const shown = (id: string): GuidePage[] => (book.pages.has(id) && !a.away.has(id) ? [book.pages.get(id)!] : []);
  let no = 0;
  const parts = (page === undefined || pagesOf(route).includes(page) ? route.parts : book.guide.parts).flatMap((part): GuidePartView[] => {
    const pages = part.pages.flatMap(shown).map((p): GuidePageLink => ({ ...linkTo(book, p), no: ++no, ...(read.has(p.id) ? { read: true as const } : {}) }));
    return pages.length ? [{ name: part.name, ...(part.line ? { line: part.line } : {}), art: artOf(book, part), pages }] : [];
  });
  const at = parts.flatMap((p) => p.pages).find((p) => !p.read)?.id;
  return { address: book.address, name: book.name, href: book.href, line: book.guide.line ?? '', paths: guideRoutes(book.guide).map((r) => ({ id: r.id, name: r.name })), path: route.id, parts, ...(at ? { at } : {}), tries: page === undefined ? (book.guide.try ?? []).flatMap((name) => practiceBlock(book, practicePath(name)) ?? []) : [], reference: book.guide.reference ?? [], all: guidePages(book.guide).flatMap(shown).map((p) => linkTo(book, p)), quizzes: quizzesOf(book).map((q) => ({ id: q.id, title: q.title, href: `${book.href}?quiz=${encodeURIComponent(q.id)}`, ...(a.passed?.has(q.id) ? { passed: true as const } : {}) })) };
}

/** One page of a guide, whole. */
export function guidePageView(a: GuideAsk, tree: GuideTree, id: string, health: PageHealth | undefined, links?: KeyLinks): GuidePageView | undefined {
  const { book } = a;
  const page = book.pages.get(id);
  const view = book.model.views.find((v): v is ResolvedDocView => v.id === id && v.kind === 'doc');
  if (!page || !view || a.away.has(id)) return undefined;
  const drawn = docPage(view, book.assets, true, undefined, links);
  if (!drawn) return undefined;
  const blocks = guideBlocks(book, page, drawn, links, a.notes);
  const end = blocks.findIndex((b) => b.kind === 'basics');
  const deep = new Set(blocks.slice(end < 0 ? blocks.length : end).flatMap((b) => (b.kind === 'html' ? [...b.html.matchAll(HEAD)].map((m) => plain(m[2]!)) : [])));
  const toc = drawn.headings.filter((h) => h.level === 2).map((h) => ({ id: h.id, title: h.text, ...(deep.has(h.id) ? { deep: true as const } : {}) }));
  const order = tree.parts.flatMap((p) => p.pages.map((x) => ({ ...x, art: p.art })));
  const at = order.findIndex((p) => p.id === id);
  const part = tree.parts.find((p) => p.pages.some((x) => x.id === id));
  const next = at >= 0 ? order[at + 1] : undefined;
  const moved = movedFrom(book, id);
  const quiz = part?.pages.at(-1)?.id === id ? tree.quizzes.find((q) => q.title === part.name) : undefined;
  return {
    id,
    title: page.title,
    line: page.line,
    kicker: part?.name ?? '',
    ...(part ? { art: part.art } : {}),
    ...(at >= 0 ? { no: order[at]!.no } : {}),
    blocks,
    toc,
    ...(Object.keys(moved).length ? { moved } : {}),
    ...(at > 0 ? { prev: order[at - 1]! } : {}),
    ...(next ? { next: { ...next, line: book.pages.get(next.id)?.line ?? '' } } : {}),
    ...(quiz ? { quiz } : {}),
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
