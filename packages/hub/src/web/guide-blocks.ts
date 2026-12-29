/**
 * What a page of a guide shows, cut into the blocks the app draws. The
 * page's Markdown is cut where a film, a deck, a diagram, or a practice
 * stands on a line of its own, at a picture whose numbers a list explains,
 * at a table of words and what they mean, and at the line that ends the
 * basics, so each is drawn by the part made for it and the words between
 * stay the page's own. A picture stays among the words, so a step keeps
 * the picture that shows it.
 */
import { framesOf, practiceOf, type KeyLinks, type Place } from '@vantage/model';
import { figureOf, layoutView } from '@vantage/layout';
import { drawDeck, renderSvg, stillOf, type DocPage } from '@vantage/render';
import { guideHref, type GuideBook, type GuidePage } from '../guide/book.ts';
import { looksOf, type MarkPlace } from '../guide/seen.ts';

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
  /** One task, done on a copy of the screen. */
  | { readonly kind: 'practice'; readonly name: string; readonly title: string; readonly done: string; readonly yours?: { readonly label: string; readonly href: string }; readonly width: number; readonly height: number; readonly steps: readonly { readonly src: string; readonly say: string; readonly box: Place }[]; readonly end: string }
  /** Where the reader does for real what they practiced, once the steps are read. */
  | { readonly kind: 'yours'; readonly label: string; readonly href: string }
  /** A picture whose numbered parts a reader points at, and what each is, as HTML. */
  | { readonly kind: 'look'; readonly src: string; readonly says: string; readonly width?: number; readonly height?: number; readonly marks: readonly MarkPlace[]; readonly parts: readonly { readonly title?: string; readonly says: string }[] }
  /** A table of words and what they mean, which hides its answers for a reader who wants to be asked. */
  | { readonly kind: 'quiz'; readonly html: string; /** It stands right under a heading. */ readonly headed: boolean }
  /** What the reader's organization adds here, as HTML. */
  | { readonly kind: 'note'; readonly html: string }
  /** The basics end here, and every detail follows. */
  | { readonly kind: 'basics' };

/** What an organization adds to a page of a guide, or to one part of it. */
export interface NoteOn {
  readonly page: string;
  readonly part?: string;
  readonly html: string;
}

export const HEAD = /<h([23]) [^>]*data-anchor="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g;
const PICTURE = /<p>\s*<img class="v-file" src="([^"]*)" alt="([^"]*)" data-file="([^"]*)"[^>]*>\s*<\/p>/g;
const ALONE = /<hr\s*\/?>|<p>\s*<span class="v-(film|fig|practice)" data-(?:film|view|practice)="([^"]*)"(?: data-target="[^"]*")?(?: data-caption="([^"]*)")?>[\s\S]*?<\/span>\s*<\/p>/g;
export const plain = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** The page's HTML with each link to another page of the guide going to that page. */
function linked(b: GuideBook, id: string, html: string): string {
  return html.replace(/<a class="v-go" data-view="([^"]*)"(?: data-target="([^"]*)")? href="[^"]*">/g, (_all, view: string, part: string | undefined) => `<a href="${guideHref(b, plain(view), part ? plain(part) : undefined)}"${view === id ? '' : ' class="g-go"'}>`);
}

export const text = (html: string): string => plain(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
/** Each picture of a screen as the link its large view opens from, at the size it reads, so the page keeps its place before it loads. */
function pictured(b: GuideBook, html: string): string {
  const looks = looksOf(b);
  return html.replace(PICTURE, (_all, src: string, alt: string, file: string) => {
    const look = looks[plain(file)];
    return `<a class="g-pic" href="${src}" title="See it large"><img src="${src}" alt="${alt}" data-file="${file}" loading="lazy" decoding="async"${look?.width && look.height ? ` width="${look.width}" height="${look.height}"` : ''}></a>`;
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

/** Where a guide keeps a practice, by its name. */
export const practicePath = (name: string): string => `pictures/practices/${name}.json`;

/** A practice as the app does it; none where it is not made yet. */
export function practiceBlock(b: GuideBook, path: string): Extract<GuideBlock, { readonly kind: 'practice' }> | undefined {
  const copy = practiceOf(b.assets.read(path));
  const srcs = copy ? framesOf(path, copy).map((f) => b.assets.href?.(f)) : [];
  if (!copy || srcs.some((x) => x === undefined)) return undefined;
  const { title, done, yours, width, height } = copy;
  return { kind: 'practice', name: path.replace(/^.*\/|\.json$/g, ''), title, done, ...(yours ? { yours } : {}), width, height, steps: copy.steps.map(({ say, box }, i) => ({ src: srcs[i]!, say, box })), end: srcs.at(-1)! };
}

/** What one number of a picture is: its name where its line opens with one, and what is said of it. */
function partSaid(html: string): { readonly title?: string; readonly says: string } {
  const line = html.replace(/^\s*<p>([\s\S]*)<\/p>\s*$/, '$1').trim();
  const m = /^(?:<(strong)>([\s\S]*?)<\/strong>|(<a [^>]*>[\s\S]*?<\/a>))([.,:]?)\s*([\s\S]*)$/.exec(line);
  const name = m?.[2] ?? m?.[3];
  if (!m || !name || !(m[4] || /\.$/.test(name)) || !m[5]) return { says: line };
  return { title: name.replace(/\.$/, ''), says: m[5].replace(/^((?:<[^>]+>)*)(\p{Ll})/u, (_all, tags: string, c: string) => `${tags}${c.toUpperCase()}`) };
}

/** A numbered picture and the list right under it, or a table. */
const SHOWN = /<a class="g-pic"[^>]*><img src="([^"]*)" alt="([^"]*)" data-file="([^"]*)"[^>]*><\/a>\s*<ol>([\s\S]*?)<\/ol>|<div class="v-table"><table>[\s\S]*?<\/table><\/div>/g;
/** What the second column of a table of meanings is called. */
const MEANS = /^(meaning|(what )?it means|what it (does|shows|changes)|what happens|in vantage)$/i;
const headsOf = (table: string): string[] => [...table.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => text(m[1]!));

/** The page's own words, with each numbered picture and each table of meanings drawn by its own part. */
function wordBlocks(b: GuideBook, html: string): GuideBlock[] {
  const looks = looksOf(b);
  const out: GuideBlock[] = [];
  const words = (s: string): void => void (s.trim() && out.push({ kind: 'html', html: s }));
  let from = 0;
  for (const m of html.matchAll(SHOWN)) {
    let block: GuideBlock | undefined;
    if (m[3] !== undefined) {
      const { marks, width, height } = looks[plain(m[3])] ?? {};
      const parts = m[4]!.split(/<li[^>]*>/).slice(1).map((x) => partSaid(x.replace(/<\/li>\s*$/, '')));
      if (marks?.length === parts.length && !m[4]!.includes('<ol')) block = { kind: 'look', src: plain(m[1]!), says: plain(m[2]!), ...(width && height ? { width, height } : {}), marks, parts };
    } else {
      const heads = headsOf(m[0]);
      // The answer of each row stands in a box of its own, so it can be hidden.
      if (heads.length === 2 && MEANS.test(heads[1]!)) block = { kind: 'quiz', headed: /<\/h[23]>\s*$/.test(html.slice(from, m.index)), html: m[0].replace(/(<\/td>\s*<td[^>]*>)([\s\S]*?)(<\/td>)/g, '$1<span>$2</span>$3') };
    }
    if (!block) continue;
    words(html.slice(from, m.index));
    out.push(block);
    from = m.index + m[0].length;
  }
  words(html.slice(from));
  return out;
}

/**
 * Puts what belongs at the end of a section there: the button that does for
 * real what the section practiced, and what the reader's organization adds
 * to it. A note on the whole page stands at the end of its basics.
 */
function sectioned(blocks: readonly GuideBlock[], notes: readonly NoteOn[]): GuideBlock[] {
  const out: GuideBlock[] = [];
  let part: string | undefined;
  let yours: GuideBlock[] = [];
  const left = new Set(notes);
  const add = (which: (n: NoteOn) => boolean): void => {
    for (const n of [...left].filter(which)) {
      out.push({ kind: 'note', html: n.html });
      left.delete(n);
    }
  };
  const close = (): void => {
    add((n) => n.part !== undefined && n.part === part);
    out.push(...yours);
    yours = [];
  };
  for (const b of blocks) {
    if (b.kind === 'basics') {
      close();
      add((n) => n.part === undefined);
      part = undefined;
    } else if (b.kind === 'practice' && b.yours) yours.push({ kind: 'yours', ...b.yours });
    if (b.kind !== 'html') {
      out.push(b);
      continue;
    }
    for (const piece of b.html.split(/(?=<h[23] )/)) {
      const head = /^<h([23]) [^>]*data-anchor="([^"]+)"/.exec(piece);
      if (head) {
        // A smaller heading goes on with the section it is in.
        if (head[1] === '2') close();
        else add((n) => n.part !== undefined && n.part === part);
        part = plain(head[2]!);
      }
      const last = out.at(-1);
      if (last?.kind === 'html') out[out.length - 1] = { kind: 'html', html: last.html + piece };
      else out.push({ kind: 'html', html: piece });
    }
  }
  close();
  add((n) => n.part === undefined);
  return out;
}

/** A page cut into what draws it. */
export function guideBlocks(b: GuideBook, page: GuidePage, drawn: DocPage, links?: KeyLinks, notes: readonly NoteOn[] = []): GuideBlock[] {
  const out: GuideBlock[] = [];
  const html = pictured(b, linked(b, page.id, drawn.html));
  const looks = looksOf(b);
  let from = 0;
  for (const m of html.matchAll(ALONE)) {
    let block: GuideBlock | undefined;
    if (!m[1]) {
      // Only the first line ends the basics; another is a line.
      if (out.some((x) => x.kind === 'basics')) continue;
      block = { kind: 'basics' };
    } else {
      const what = plain(m[2]!);
      if (m[1] === 'film') {
        const says = plain(/aria-label="([^"]*)"/.exec(m[0])?.[1] ?? '');
        const [src, still, seconds] = [b.assets.href?.(what), b.assets.href?.(stillOf(what)), looks[what]?.seconds];
        block = src ? { kind: 'film', src, ...(still ? { still } : {}), says, ...(seconds ? { seconds } : {}) } : undefined;
      } else if (m[1] === 'practice') block = practiceBlock(b, what);
      else {
        block = figure(b, what, plain(m[3] ?? ''), links);
        if (!block) continue;
      }
      // A film or a practice that is not made yet is left out.
    }
    out.push(...wordBlocks(b, html.slice(from, m.index)));
    if (block) out.push(block);
    from = m.index + m[0].length;
  }
  out.push(...wordBlocks(b, html.slice(from)));
  return sectioned(out, notes.filter((n) => n.page === page.id));
}
