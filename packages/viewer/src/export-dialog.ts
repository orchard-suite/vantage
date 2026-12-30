/**
 * Export, in the hub: pick a format, which views or slides, the theme and
 * the title block, and download. The hub renders the file the way a
 * publication would, so what comes down is what a publication would send.
 * The dialog fetches it first, so a file that could not be made is said
 * here and never saved.
 */
import type { BundleView } from './bundle.ts';
import type { ExportFormat, ExportOptions, HubClient } from './hub.ts';
import { Dialog, segmented, switchRow } from './dialog.ts';
import { h } from './dom.ts';
import { icon } from './icons.ts';

/** What is open: a deck, a page of words, or a diagram. */
type Shown = 'deck' | 'page' | 'diagram';

interface FormatInfo {
  readonly id: ExportFormat;
  readonly name: string;
  readonly note: string;
  /** What it says on a deck, when that is not the same. */
  readonly deckNote?: string;
  /** What it says on a page of words, when that is not the same. */
  readonly pageNote?: string;
  /** The kinds of view it is for. */
  readonly on: readonly Shown[];
  /** One file holds everything chosen; the others make a file per view or slide. */
  readonly bundled: boolean;
  /** Always the whole document, or on a deck the whole deck. */
  readonly whole?: boolean;
}

const FORMATS: readonly (readonly [string, readonly FormatInfo[]])[] = [
  ['Pictures', [
    { id: 'png', name: 'PNG', note: 'For slides, chat and docs', deckNote: 'A picture of each slide', on: ['deck', 'diagram'], bundled: false },
    { id: 'svg', name: 'SVG', note: 'Sharp at any size', on: ['deck', 'diagram'], bundled: false },
    { id: 'pdf', name: 'PDF', note: 'Vector, one view per page', deckNote: 'One slide per page', pageNote: 'To print, send, or attach', on: ['deck', 'page', 'diagram'], bundled: true },
  ]],
  ['Share it live', [{ id: 'html', name: 'Interactive page', note: 'Views, hover, walkthroughs, offline', deckNote: 'Opens in a browser, offline', pageNote: 'Opens in a browser, offline', on: ['deck', 'page', 'diagram'], bundled: true, whole: true }]],
  ['Other tools', [
    { id: 'pptx', name: 'PowerPoint', note: 'The whole deck, with its notes', on: ['deck'], bundled: true, whole: true },
    { id: 'drawio', name: 'draw.io', note: 'Keep editing by hand', on: ['diagram'], bundled: true },
    { id: 'vsdx', name: 'Visio', note: 'Opens in Visio and Lucidchart', on: ['diagram'], bundled: true },
  ]],
];
const BADGE: Record<ExportFormat, string> = { png: 'PNG', svg: 'SVG', pdf: 'PDF', pptx: 'PPTX', html: 'HTML', drawio: 'DIO', vsdx: 'VSDX' };
const EXT: Record<ExportFormat, string> = { png: 'PNG', svg: 'SVG', pdf: 'PDF', pptx: 'PowerPoint', html: 'page', drawio: 'draw.io', vsdx: 'Visio' };

export class ExportDialog {
  private readonly dialog: Dialog;
  private format: ExportFormat = 'png';
  private scope: 'this' | 'all' = 'this';
  private theme: ExportOptions['theme'] = 'light';
  private titleBlock = false;
  private readonly cta: HTMLButtonElement;
  private readonly note = h('p', 'v-exp-note');
  private scopeRow: HTMLElement | undefined;
  private formatButtons: HTMLButtonElement[] = [];
  /** The file being made, until it is here or the dialog closes. */
  private making: AbortController | undefined;

  constructor(private readonly hub: HubClient, private readonly current: () => BundleView | undefined, private readonly views: () => readonly BundleView[], private readonly slide: () => number, docTitle: string) {
    this.dialog = new Dialog(`Export ${docTitle}`, 'Same layout in every format. The file is drawn from the latest version.', () => this.making?.abort());
    this.note.setAttribute('role', 'status');
    this.cta = h('button', 'btn primary');
    this.cta.type = 'button';
    this.cta.dataset['autofocus'] = '';
    this.cta.addEventListener('click', () => void this.download());
    const cancel = h('button', 'btn ghost', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => this.dialog.close());
    this.dialog.foot.append(h('span', 'f-hint v-dlg-foot-note', 'Big documents take a few seconds.'), cancel, this.cta);
  }

  open(): void {
    // A deck leaves whole unless a person asks for one slide.
    this.scope = this.deck ? 'all' : 'this';
    if (!this.formats().some((f) => f.id === this.format)) this.format = this.formats()[0]!.id;
    this.build();
    this.sync();
    this.dialog.open();
  }

  private get deck(): BundleView | undefined {
    const view = this.current();
    return view?.kind === 'deck' ? view : undefined;
  }

  private get shown(): Shown {
    const kind = this.current()?.kind;
    return kind === 'deck' ? 'deck' : kind === 'doc' ? 'page' : 'diagram';
  }

  /** The document's pages of words. */
  private get pages(): readonly BundleView[] {
    return this.views().filter((v) => v.kind === 'doc' && !v.hidden);
  }

  private fits(f: FormatInfo): boolean {
    return f.on.includes(this.shown);
  }

  private formats(): readonly FormatInfo[] {
    return FORMATS.flatMap(([, list]) => list).filter((f) => this.fits(f));
  }

  /** What can be chosen for the view that is open. */
  private build(): void {
    const { deck, shown } = this;
    const page = shown === 'page';
    const formats = h('div', 'v-exp-formats');
    formats.setAttribute('role', 'radiogroup');
    formats.setAttribute('aria-label', 'Format');
    this.formatButtons = [];
    for (const [group, all] of FORMATS) {
      const list = all.filter((x) => this.fits(x));
      if (!list.length) continue;
      formats.appendChild(h('div', 'caps v-exp-group', page && group === 'Pictures' ? 'A file' : group));
      for (const f of list) {
        const b = h('button', 'v-exp-fmt');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.dataset['f'] = f.id;
        const words = h('span', 'v-exp-fmt-words');
        words.append(h('b', undefined, f.name), h('span', undefined, (deck && f.deckNote) || (page && f.pageNote) || f.note));
        b.append(h('span', 'v-exp-ext', BADGE[f.id]), words);
        b.addEventListener('click', () => {
          this.format = f.id;
          this.sync();
        });
        this.formatButtons.push(b);
        formats.appendChild(b);
      }
    }
    const what = deck ? 'Slides' : page ? 'Pages' : 'Views';
    const scope = segmented(what, deck ? ([['all', 'Every slide'], ['this', 'This slide']] as const) : page ? ([['this', 'This page'], ['all', 'Every page']] as const) : ([['this', 'This view'], ['all', 'Every view']] as const), this.scope, (v) => {
      this.scope = v;
      this.sync();
    });
    this.scopeRow = this.field(what, scope.el);
    const theme = segmented('Theme', [['light', 'Light'], ['dark', 'Dark'], ['print', 'Print'], ['colorblind', 'Colorblind']] as const, this.theme, (v) => {
      this.theme = v;
      this.sync();
    });
    const opts = h('div', 'v-exp-opts');
    opts.append(this.scopeRow);
    // A page prints as dark words on white, with no title block.
    if (!page) opts.append(this.field('Theme', theme.el));
    if (shown === 'diagram') {
      opts.append(switchRow('Title block', 'Name, view, version and date along the foot', this.titleBlock, (on) => {
        this.titleBlock = on;
        this.sync();
      }));
    }
    opts.appendChild(this.note);
    const grid = h('div', 'v-exp');
    grid.append(formats, opts);
    this.dialog.body.replaceChildren(grid);
  }

  private field(label: string, control: HTMLElement): HTMLElement {
    const f = h('div', 'v-dlg-field');
    f.append(h('span', 'caps', label), control);
    return f;
  }

  private get info(): FormatInfo {
    return this.formats().find((f) => f.id === this.format)!;
  }

  private get chosen(): ExportOptions {
    const { deck, info } = this;
    const view = this.current();
    // A deck is always named: beside diagrams, every view would leave it out.
    // So is every page of words, for the same reason.
    const named = !view || (info.whole && !deck) ? undefined : deck || this.scope === 'this' ? [view.id] : this.shown === 'page' ? this.pages.map((v) => v.id) : undefined;
    const slide = deck && !info.whole && this.scope === 'this' ? deck.deck?.slides[this.slide()]?.id : undefined;
    return { format: this.format, ...(named ? { views: named } : {}), ...(slide !== undefined ? { slide } : {}), theme: this.theme, titleBlock: this.shown === 'diagram' && this.titleBlock };
  }

  private async download(): Promise<void> {
    if (this.making) return;
    const making = new AbortController();
    this.making = making;
    this.cta.disabled = true;
    this.say('Making the file.');
    try {
      const file = await this.hub.exportFile(this.chosen, making.signal);
      save(file.blob, file.name);
      if (file.warning) this.say(`Downloaded, but: ${file.warning}.`, true);
      else this.dialog.close();
    } catch (e) {
      if (!making.signal.aborted) this.say(`Nothing was downloaded: ${(e as Error).message}.`, true);
    } finally {
      this.making = undefined;
      this.cta.disabled = false;
    }
  }

  private say(words: string, bad = false): void {
    this.note.textContent = words;
    this.note.classList.toggle('bad', bad);
    // On a phone the note lies below the formats, out of sight.
    if (this.making) this.note.scrollIntoView({ block: 'nearest' });
  }

  private sync(): void {
    const { info, deck } = this;
    for (const b of this.formatButtons) b.setAttribute('aria-checked', String(b.dataset['f'] === this.format));
    this.scopeRow!.hidden = Boolean(info.whole) || (this.shown === 'page' && this.pages.length < 2);
    this.cta.replaceChildren(icon('export'), h('span', undefined, `Download ${EXT[this.format]}`));
    this.say(deck ? this.deckNote(deck, info) : this.viewNote(info));
  }

  private deckNote(deck: BundleView, info: FormatInfo): string {
    const n = deck.deck?.slides.length ?? 0;
    if (info.id === 'html') return 'One page with the whole document. It works offline and asks the hub for a newer version when it opens.';
    if (info.id === 'pptx') return 'The whole deck. A slide designed as a page comes as a picture.';
    if (this.scope === 'this') return `One ${EXT[info.id]} of slide ${this.slide() + 1}, ${deck.deck?.slides[this.slide()]?.title ?? deck.title}.`;
    if (n === 1) return `One ${EXT[info.id]} of the slide.`;
    return info.bundled ? `One file with ${n} slides, one on each page.` : `A zip with one ${EXT[info.id]} for each slide, ${n} in all.`;
  }

  private viewNote(info: FormatInfo): string {
    if (this.shown === 'page' && !info.whole) return this.scope === 'this' || this.pages.length < 2 ? `One PDF of ${this.current()?.title ?? 'this page'}.` : `One PDF with ${this.pages.length} pages, one after the other.`;
    if (this.shown === 'page') return 'One page with the whole document. It works offline and asks the hub for a newer version when it opens.';
    if (info.whole) return 'One page with every view, the picker, hover and walkthroughs. It works offline and asks the hub for a newer version when it opens.';
    const view = this.current();
    const count = this.scope === 'this' && view ? 1 : this.views().filter((v) => !v.hidden).length;
    if (info.bundled) return `One file with ${count === 1 ? 'this view' : `${count} views`}.`;
    return count === 1 ? `One ${EXT[info.id]} of ${view?.title ?? 'this view'}.` : `A zip with one ${EXT[info.id]} per view, ${count} in all.`;
  }
}

/** Hands a file to the browser to save under its name. */
function save(blob: Blob, name: string): void {
  const a = h('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // The browser may still be reading it when the click returns.
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
