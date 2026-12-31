/**
 * The reader: a doc view's page. The page names boxes and views by id and
 * the reader fills them in from the bundle on the page: a box becomes a
 * chip with its name, a view becomes a figure of its picture, and a link
 * goes where the viewer's routes go. Beside a view, the boxes a passage
 * names light up on the stage as the passage is read, and a box picked on
 * the stage marks its mentions in the prose.
 */
import { atEnd } from './life.ts';
import { lentHref, type BundleBox, type BundleView } from './bundle.ts';
import { button, h } from './dom.ts';
import { icon } from './icons.ts';
import { formatRoute, go } from './router.ts';
import { Tip } from './tip.ts';

export interface ReaderHost {
  readonly area: HTMLElement;
  /** The title card over the stage, which carries the app's own line while no page is read. */
  readonly titles: HTMLElement;
  /** The root element, where the reading classes go. */
  readonly root: HTMLElement;
  views(): readonly BundleView[];
  /** A picture by the id a page names it with: a view of this document, or one another document lends. */
  picture(id: string | undefined): BundleView | undefined;
  /** A box's name by its id, drawn or not. */
  name(id: string): string | undefined;
  /** The picture on the stage while a page is read beside a view. */
  drawn(): BundleView | undefined;
  /** Selects a box on the stage. */
  select(id: string): void;
  /** Lights boxes on the stage and frames them; undefined lights everything. */
  light(ids: readonly string[] | undefined): void;
  narrow(): boolean;
  /** The reader took or gave back room: the stage frames its picture again. */
  resized(): void;
}

interface Section {
  readonly el: HTMLElement | undefined;
  readonly nodes: string[];
  top: number;
}

/** How far down the reader a heading counts as the one being read: a third of the way, and never less than this. */
const READ_LINE = 96;
const READ_SHARE = 0.34;

/** The chips of a page: a box of its own document, and a box of another. */
const CHIPS = 'a.v-ref, a.v-away[data-box]';

function attr(value: string): string {
  return value.replace(/["\\]/g, '\\$&');
}

export class Reader {
  readonly el: HTMLElement;
  private readonly scroll: HTMLElement;
  private readonly page: HTMLElement;
  private readonly toc: HTMLElement;
  private readonly list: HTMLElement;
  private readonly find: HTMLInputElement;
  private readonly tip: Tip;
  private view: BundleView | undefined;
  private html: string | undefined;
  private beside = false;
  /** The document that lends the picture beside the page; its boxes are named in the prose as `[[document>box]]`. */
  private lender: string | undefined;
  private sections: Section[] = [];
  private current = -1;
  private lit = '';
  private frame = 0;
  /** The page being edited, and the app's editor that stands where its prose was. */
  private edited: { readonly view: string; readonly el: HTMLElement } | undefined;
  private readonly hearers: ((view: BundleView | undefined) => void)[] = [];
  private underCard = false;
  /** A line of the app's own, under the title the reader sees: the page's, or the title card's. */
  private own: HTMLElement | undefined;
  private stamp: HTMLElement | undefined;

  constructor(private readonly host: ReaderHost) {
    this.el = h('div', 'v-read');
    this.scroll = h('div', 'v-read-scroll');
    this.scroll.tabIndex = 0;
    this.scroll.setAttribute('role', 'document');
    this.page = h('article', 'v-read-page');
    this.scroll.appendChild(this.page);
    this.toc = h('nav', 'v-read-toc');
    this.toc.setAttribute('aria-label', 'On this page');
    this.find = h('input', 'v-read-find');
    this.find.type = 'search';
    this.find.placeholder = 'Find on this page';
    this.find.setAttribute('aria-label', 'Find a heading on this page');
    this.find.addEventListener('input', () => this.filter());
    this.list = h('div', 'v-read-list');
    this.toc.append(h('h4', undefined, 'On this page'), this.find, this.list);
    this.el.append(this.scroll, this.toc);
    host.area.appendChild(this.el);
    this.tip = new Tip(host.area);
    this.scroll.addEventListener('scroll', () => this.onScroll(), { passive: true });
    const measure = new ResizeObserver(() => this.measure());
    measure.observe(this.page);
    atEnd(() => measure.disconnect());
    this.list.addEventListener('click', () => this.el.classList.remove('v-toc-open'));
  }

  get open(): boolean {
    return this.view !== undefined;
  }

  /** The width the reader covers at the stage's left, for the camera. */
  get inset(): number {
    return this.open && this.beside ? this.el.offsetWidth : 0;
  }

  /** The page in front of the person. */
  get reading(): BundleView | undefined {
    return this.underCard ? undefined : this.view;
  }

  /** Tells `hear` the page a person reads now, then each one after it, and none when it closes or the document's front card covers it. */
  onPage(hear: (view: BundleView | undefined) => void): void {
    this.hearers.push(hear);
    hear(this.reading);
  }

  private turned(): void {
    for (const hear of this.hearers) hear(this.reading);
  }

  /** The document's front card came over the page, or left it. */
  covered(on: boolean): void {
    this.underCard = on;
    this.turned();
  }

  /** Shows a doc view's page, or closes the reader. The same page shown again keeps its place. */
  show(view: BundleView | undefined): void {
    const was = this.inset;
    const doc = view?.kind === 'doc' ? view.doc : undefined;
    this.view = doc ? view : undefined;
    this.turned();
    const base = this.host.picture(view?.beside);
    this.beside = Boolean(doc && base && !this.host.narrow());
    this.lender = this.beside ? (base?.away?.document ?? view?.asDocument) : undefined;
    this.host.root.classList.toggle('v-reading', this.open);
    this.host.root.classList.toggle('v-reading-beside', this.beside);
    if (!doc || !view) {
      this.html = undefined;
      this.place();
      this.tip.hide();
      if (was) this.host.resized();
      return;
    }
    const key = `${view.id}\n${this.beside}\n${doc.html}`;
    if (key !== this.html) {
      // A newer copy of the page the reader is on keeps their place; another page opens at its top.
      const top = this.html?.startsWith(`${view.id}\n${this.beside}\n`) ? this.scroll.scrollTop : 0;
      this.html = key;
      this.render(view, base && !this.beside ? base : undefined);
      this.scroll.scrollTop = top;
    }
    this.fill();
    this.measure();
    if (this.inset !== was) this.host.resized();
  }

  /** Takes a line of the app's own, to stand under the title from here on. */
  under(el: HTMLElement): void {
    this.own = el;
    el.classList.add('v-under');
    this.place();
  }

  /** Takes a short mark of the app's own, to stand after a page's title from here on; a diagram's title never shows it. */
  stamped(el: HTMLElement): void {
    this.stamp = el;
    el.classList.add('v-read-stamp');
    this.place();
  }

  /** Puts the app's editor in place of the open page's prose, or takes it away. It stays with its page: another page read meanwhile shows its own prose. */
  edit(el: HTMLElement | undefined): void {
    this.edited?.el.remove();
    this.edited = el && this.view ? { view: this.view.id, el } : undefined;
    this.placeEditor();
    if (!el) this.measure();
  }

  private placeEditor(): void {
    const here = this.edited !== undefined && this.edited.view === this.view?.id;
    this.el.classList.toggle('v-read-editing', here);
    if (here) this.page.append(this.edited!.el);
  }

  /** A picture a page may show, by the id it names it with. */
  pictureOf(id: string): BundleView | undefined {
    return this.host.picture(id);
  }

  /** A box's name, drawn or not. */
  nameOf(id: string): string | undefined {
    return this.home(id)?.box.name ?? this.host.name(id);
  }

  /** Where a file of the document is drawn from on the page now. */
  fileHref(path: string): string | undefined {
    const el = this.page.querySelector<HTMLImageElement>(`.v-prose [data-file="${attr(path)}"]`);
    return el?.src;
  }

  /** Puts the app's line under the title on the screen now. */
  private place(): void {
    if (this.stamp && this.open) this.page.querySelector('.v-read-titles')?.append(this.stamp);
    else this.stamp?.remove();
    if (!this.own) return;
    if (!this.open) this.host.titles.append(this.own);
    else this.page.querySelector('.v-read-tocbtn')?.before(this.own);
  }

  /** Scrolls to a heading by its anchor, else to the first mention of a box. */
  goTo(target: string | undefined): void {
    if (!target || !this.open) return;
    const el = this.page.querySelector<HTMLElement>(`[data-anchor="${attr(target)}"]`) ?? [...this.page.querySelectorAll<HTMLElement>(CHIPS)].find((a) => this.boxOf(a) === target);
    if (!el) return;
    el.scrollIntoView({ block: el.dataset['anchor'] !== undefined ? 'start' : 'center' });
    el.classList.remove('v-flash');
    void el.offsetWidth;
    el.classList.add('v-flash');
  }

  /** Marks the mentions of the box picked on the stage. */
  mark(node: string | undefined): void {
    for (const a of this.page.querySelectorAll<HTMLElement>(CHIPS)) a.classList.toggle('on', node !== undefined && this.boxOf(a) === node);
  }

  /** The box a chip names on the stage: a box of this document, or one of the document that lends the picture beside the page. */
  private boxOf(a: HTMLElement): string | undefined {
    if (a.classList.contains('v-ref')) return a.dataset['node'];
    return this.lender !== undefined && a.dataset['document'] === this.lender ? a.dataset['box'] : undefined;
  }

  private render(view: BundleView, lead: BundleView | undefined): void {
    const doc = view.doc!;
    const head = h('header', 'v-read-head');
    if (view.group) head.appendChild(h('p', 'v-read-group', view.group));
    const title = h('h1', 'v-read-title', view.title);
    title.id = 'v-view-title';
    const row = h('div', 'v-read-titles');
    row.appendChild(title);
    head.appendChild(row);
    if (view.question) head.appendChild(h('p', 'v-read-lede', view.question));
    const tocBtn = button('', () => this.el.classList.toggle('v-toc-open'), 'Show the headings of this page', 'v-btn v-read-tocbtn');
    tocBtn.append(icon('notes'), h('span', undefined, 'On this page'));
    head.appendChild(tocBtn);
    const prose = h('div', 'v-prose');
    prose.innerHTML = doc.html || '<p class="v-read-empty">This page has no text yet.</p>';
    // A page that opens with its own title says it once: the heading's anchor moves to the title.
    const lead1 = prose.firstElementChild;
    const repeats = lead1?.tagName === 'H1' && same(lead1.textContent, view.title) ? lead1 : undefined;
    if (repeats) {
      const anchor = (repeats as HTMLElement).dataset['anchor'];
      if (anchor !== undefined) title.dataset['anchor'] = anchor;
      repeats.remove();
    }
    // On a phone the view a page is read with leads the page as a figure.
    if (lead) prose.prepend(this.figure(lead.id, undefined, lead.title));
    this.page.dataset['view'] = view.id;
    this.page.replaceChildren(head, prose);
    this.place();
    this.placeEditor();
    for (const el of prose.querySelectorAll<HTMLElement>('[data-anchor]')) {
      const a = h('a', 'v-anchor', '#');
      a.href = formatRoute({ view: view.id, node: el.dataset['anchor']! });
      a.setAttribute('aria-label', 'Link to this heading');
      el.appendChild(a);
    }
    this.buildToc(view, title.dataset['anchor']);
    this.wire(prose);
  }

  private buildToc(view: BundleView, titled: string | undefined): void {
    const hs = (view.doc?.headings ?? []).filter((x) => x.level <= 4 && x.id !== titled);
    const top = Math.min(...hs.map((x) => x.level));
    this.list.replaceChildren(
      ...hs.map((x) => {
        const a = h('a', undefined, x.text);
        a.href = formatRoute({ view: view.id, node: x.id });
        a.dataset['anchor'] = x.id;
        a.title = x.text;
        a.style.setProperty('--depth', String(x.level - top));
        return a;
      }),
    );
    this.el.classList.toggle('v-read-notoc', hs.length < 3);
    this.find.value = '';
    this.find.hidden = hs.length < 12;
  }

  private filter(): void {
    const q = this.find.value.trim().toLowerCase();
    for (const a of this.list.children) (a as HTMLElement).hidden = Boolean(q) && !(a.textContent ?? '').toLowerCase().includes(q);
  }

  /** One figure of a view's picture, opening the view on click. */
  private figure(viewId: string, target: string | undefined, caption: string): HTMLElement {
    const fig = h('figure', 'v-figure');
    fig.dataset['view'] = viewId;
    if (target) fig.dataset['target'] = target;
    const pic = h('a', 'v-figure-pic');
    const lent = this.host.picture(viewId);
    pic.href = (lent && lentHref(lent)) ?? formatRoute({ view: viewId, ...(target ? { node: target } : {}) });
    const cap = h('figcaption');
    cap.appendChild(h('span', undefined, caption));
    const open = h('a', 'v-go', 'Open view');
    open.href = pic.href;
    cap.appendChild(open);
    fig.append(pic, cap);
    return fig;
  }

  private wire(prose: HTMLElement): void {
    for (const span of prose.querySelectorAll<HTMLElement>('span.v-fig')) {
      const fig = this.figure(span.dataset['view']!, span.dataset['target'], span.dataset['caption'] ?? '');
      const p = span.parentElement;
      if (p && p.tagName === 'P' && p.childNodes.length === 1) p.replaceWith(fig);
      else span.replaceWith(fig);
    }
    // A thing of the hub stands in a block of its own; the hub's client draws it for the reader (embeds.ts).
    for (const span of prose.querySelectorAll<HTMLElement>('span.v-embed')) {
      const p = span.parentElement;
      const alone = p?.tagName === 'P' && p.childNodes.length === 1;
      const fig = h('figure', 'v-embedded', span.textContent ?? '');
      fig.dataset['embed'] = span.dataset['embed']!;
      fig.dataset['caption'] = span.dataset['caption'] ?? '';
      (alone ? p : span).replaceWith(fig);
    }
    prose.addEventListener('click', (e) => {
      const ref = (e.target as Element).closest<HTMLElement>(CHIPS);
      if (!ref) return;
      const id = this.boxOf(ref);
      const onStage = id !== undefined && this.beside && this.host.drawn()?.boxes.some((b) => b.id === id);
      // A box of another document goes there, unless its picture is the one beside the page.
      if (!ref.classList.contains('v-ref') && !onStage) return;
      e.preventDefault();
      if (id === undefined) return;
      if (onStage) return this.host.select(id);
      const where = this.home(id);
      if (where) go({ view: where.view.id, node: id });
    });
    prose.addEventListener('mouseover', (e) => {
      const ref = (e.target as Element).closest<HTMLElement>('a.v-ref');
      const box = ref ? this.home(ref.dataset['node']!)?.box : undefined;
      const text = box?.description ?? box?.subtitle;
      if (ref && text) this.tip.show(ref, text);
      else this.tip.hide();
    });
    prose.addEventListener('mouseleave', () => this.tip.hide());
  }

  /** The first picture that draws a box, and the box as drawn there. */
  private home(id: string): { view: BundleView; box: BundleBox } | undefined {
    for (const view of this.host.views()) {
      if (view.kind === 'doc' || view.kind === 'walkthrough') continue;
      const box = view.boxes.find((b) => b.id === id);
      if (box) return { view, box };
    }
    return undefined;
  }

  /** Fills chips and figures from the bundle on hand; runs again when a newer bundle arrives. */
  private fill(): void {
    for (const a of this.page.querySelectorAll<HTMLElement>('a.v-ref')) {
      const id = a.dataset['node']!;
      const at = this.home(id);
      if (!a.dataset['words']) a.dataset['words'] = a.textContent ? 'own' : 'name';
      if (a.dataset['words'] === 'name') a.textContent = at?.box.name ?? this.host.name(id) ?? id;
      // A box no picture draws has nowhere to go: it reads as a name.
      a.classList.toggle('plain', !at);
      a.setAttribute('role', 'button');
      a.tabIndex = 0;
    }
    // A figure of another document's picture comes drawn with the page; the bundle here fills only its own.
    for (const fig of this.page.querySelectorAll<HTMLElement>('figure.v-figure:not(.v-fig-away)')) {
      const view = this.host.picture(fig.dataset['view']);
      const pic = fig.querySelector<HTMLElement>('.v-figure-pic')!;
      const cap = fig.querySelector<HTMLElement>('figcaption span')!;
      if (!view || view.kind === 'doc') {
        pic.replaceChildren(h('span', 'v-fig-missing', `No view has the id ${fig.dataset['view']}`));
        continue;
      }
      if (!cap.textContent) cap.textContent = view.title;
      if (pic.dataset['svg'] === view.svg) continue;
      pic.dataset['svg'] = view.svg;
      pic.innerHTML = view.svg;
      const svg = pic.querySelector('svg');
      svg?.removeAttribute('width');
      svg?.removeAttribute('height');
      svg?.setAttribute('role', 'img');
      svg?.setAttribute('aria-label', view.title);
    }
  }

  /** Where each heading sits, and the boxes named under it. */
  private measure(): void {
    if (!this.open) return;
    const prose = this.page.querySelector<HTMLElement>('.v-prose');
    if (!prose) return;
    const base = this.page.getBoundingClientRect().top;
    const sections: Section[] = [{ el: undefined, nodes: [], top: 0 }];
    for (const el of prose.querySelectorAll<HTMLElement>(`[data-anchor], ${CHIPS}`)) {
      const box = el.dataset['anchor'] === undefined ? this.boxOf(el) : undefined;
      if (el.dataset['anchor'] !== undefined) sections.push({ el, nodes: [], top: el.getBoundingClientRect().top - base });
      else if (box) sections[sections.length - 1]!.nodes.push(box);
    }
    this.sections = sections;
    this.current = -1;
    this.onScroll();
  }

  private onScroll(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const line = this.scroll.scrollTop + Math.max(READ_LINE, this.scroll.clientHeight * READ_SHARE);
      let lo = 0;
      let hi = this.sections.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (this.sections[mid]!.top <= line) lo = mid;
        else hi = mid - 1;
      }
      if (lo === this.current) return;
      this.current = lo;
      const s = this.sections[lo];
      const anchor = s?.el?.dataset['anchor'];
      for (const a of this.list.children) a.classList.toggle('on', anchor !== undefined && (a as HTMLElement).dataset['anchor'] === anchor);
      this.list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
      if (!this.beside) return;
      const drawn = new Set(this.host.drawn()?.boxes.map((b) => b.id));
      const ids = [...new Set(s?.nodes ?? [])].filter((id) => drawn.has(id));
      const key = ids.join(' ');
      if (key === this.lit) return;
      this.lit = key;
      this.host.light(ids.length ? ids : undefined);
    });
  }
}

/** Two headings say the same thing: the same words, whatever the case and spacing. */
function same(a: string | null, b: string): boolean {
  const norm = (x: string) => x.replace(/\s+/g, ' ').trim().toLowerCase();
  return a !== null && norm(a) === norm(b);
}
