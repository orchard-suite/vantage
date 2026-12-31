/**
 * What a page is part of (VANW-267): under its text, every page, record,
 * item, and journal passage that links to it; on a glossary page, what
 * names each term; and in its text, the first use of each glossary word,
 * linked to its definition with no markup (VAN-3099). The hub answers it
 * for this reader each time the page is drawn, so it follows links made
 * and taken away anywhere, with no edit here.
 */
import { wordFinder } from '@vantage/model/words';
import { h } from './dom.ts';

/** One thing that links here or names it, as the hub lists it. */
export interface NamedIn {
  readonly kind: 'page' | 'diagram' | 'record' | 'item' | 'day';
  readonly title: string;
  readonly part?: string;
  readonly space: string;
  readonly url: string;
}

export interface NamedList {
  readonly in: readonly NamedIn[];
  readonly more: number;
}

export interface LinkedAnswer {
  readonly from: NamedList;
  /** Each word the page uses with no markup, and where its definition is. */
  readonly words: Readonly<Record<string, { readonly url: string; readonly title: string }>>;
  /** What names each term this page defines, by the term's heading. */
  readonly terms: Readonly<Record<string, NamedList>>;
}

export interface LinkedSource {
  linked(view: string, opens: boolean): Promise<LinkedAnswer>;
}

/** Where a word is never linked: code, a link, a heading, and a picture. */
const APART = 'a,code,pre,kbd,samp,h1,h2,h3,h4,h5,h6,figure,svg,button';

/** Links the first use of each term in a page's text, in the reader's own words. */
export function linkWords(prose: HTMLElement, words: LinkedAnswer['words']): void {
  const find = wordFinder(Object.keys(words));
  const done = new Set<string>();
  const walker = prose.ownerDocument.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement?.closest(APART)) texts.push(n as Text);
  for (const text of texts) {
    let rest = text;
    let from = 0;
    for (const hit of find(text.data)) {
      const term = words[hit.word];
      if (!term || done.has(term.url)) continue;
      done.add(term.url);
      const word = rest.splitText(hit.at - from);
      rest = word.splitText(hit.word.length);
      from = hit.at + hit.word.length;
      const a = h('a', 'v-term');
      a.href = term.url;
      a.title = term.title;
      word.replaceWith(a);
      a.append(word);
    }
  }
}

const KIND: Readonly<Record<NamedIn['kind'], string>> = { page: 'Page', diagram: 'Diagram', record: 'Record', item: 'Item', day: 'Journal' };

function list(l: NamedList): HTMLElement {
  const ul = h('ul');
  for (const x of l.in) {
    const li = h('li');
    const a = h('a', undefined, x.title);
    a.href = x.url;
    li.append(a, h('span', undefined, `${x.part ?? KIND[x.kind]}, ${x.space}`));
    ul.append(li);
  }
  if (l.more) ul.append(h('li', 'v-linked-more', `And ${l.more} more`));
  return ul;
}

/** Under each term of a glossary page, the pages and passages that name it, folded to one line. */
function underTerms(prose: HTMLElement, terms: LinkedAnswer['terms']): void {
  const headings = [...prose.querySelectorAll<HTMLElement>('[data-anchor]')].filter((x) => x.parentElement === prose);
  headings.forEach((x, i) => {
    const named = terms[x.dataset['anchor'] ?? ''];
    if (!named) return;
    const n = named.in.length + named.more;
    const fold = h('details', 'v-named');
    fold.append(h('summary', undefined, `Named in ${n} place${n === 1 ? '' : 's'}`), list(named));
    const next = headings[i + 1];
    if (next) next.before(fold);
    else prose.append(fold);
  });
}

function section(from: NamedList): HTMLElement {
  const el = h('section', 'v-linked');
  const title = h('h2', undefined, 'Linked from');
  title.id = 'v-linked-title';
  el.setAttribute('aria-labelledby', title.id);
  el.append(title, from.in.length ? list(from) : h('p', undefined, 'Nothing you may open links to this page yet.'));
  return el;
}

export class Linked {
  /** The page texts already asked about: a page drawn again is a new one. */
  private readonly read = new WeakSet<Element>();

  constructor(
    private readonly source: LinkedSource,
    /** Whether a page is the one its document opens on. */
    private readonly opens: (view: string) => boolean,
  ) {}

  /** Fills in the page on the screen, once each time it is drawn. */
  async show(root: ParentNode): Promise<void> {
    const page = root.querySelector<HTMLElement>('.v-read-page[data-view]');
    const prose = page?.querySelector<HTMLElement>('.v-prose');
    const view = page?.dataset['view'];
    if (!page || !prose || !view || this.read.has(prose)) return;
    this.read.add(prose);
    let r: LinkedAnswer;
    try {
      r = await this.source.linked(view, this.opens(view));
    } catch {
      // A reader the hub refuses (a guest) sees the page alone.
      return;
    }
    // The reader went on, or a newer copy of the page took its place.
    if (prose.parentElement !== page) return;
    linkWords(prose, r.words);
    underTerms(prose, r.terms);
    page.append(section(r.from));
  }
}
