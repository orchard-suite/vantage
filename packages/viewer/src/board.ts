/**
 * A whiteboard on the stage (VAN-3056). It shows the board as this person
 * has it now: the newest saved one with what they did since laid over it,
 * drawn here at once by the layout engine and by the hub when it catches
 * up. Acts go to the hub a moment after a hand rests. A note that became
 * work and a thing the board embeds are drawn live in their own place among
 * the marks, so what lies over them stays over them.
 */
import type { BoardMark, BoardOp, BoardState } from '@vantage/model/resolved';
import { applyBoard } from '@vantage/model/resolved';
import type { LayoutKit } from '@vantage/render/engine';
import { RULES } from '@vantage/layout/style';
import type { App } from './app.ts';
import { BoardBook } from './board-book.ts';
import { withPicture, type Bundle, type BundlePicture, type BundleView } from './bundle.ts';
import { h } from './dom.ts';
import { HubError, type BoardActed, type HubClient } from './hub.ts';
import { alive, atEnd } from './life.ts';

/** How long a hand rests before what it did is saved, and how long until a save that did not arrive is tried again. */
const REST_MS = 600;
const RETRY_MS = 5000;
/** How often what a board embeds is read again while someone looks at it. */
const FRESH_MS = 60_000;
/** A picture whose file the page does not hold: a clear pixel, until the hub draws it. */
const CLEAR = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const SVG = 'http://www.w3.org/2000/svg';

export interface BoardHost {
  readonly client: Pick<HubClient, 'board'>;
  /** Notes a version this browser saved, so its picture is not said to be someone else's. */
  readonly own: (version: string) => void;
  readonly say: (text: string, tone?: 'ok' | 'warn' | 'error') => void;
  /** Reads the live things on the stage again: the items named, and what is embedded. */
  readonly refresh: (root: HTMLElement) => void;
}

/** One text for a board, whatever order its fields came in. */
function canon(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(canon);
  if (typeof x !== 'object' || x === null) return x;
  return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, canon(v)]));
}
const same = (a: BoardState, b: BoardState): boolean => JSON.stringify(canon([a.marks, a.arrows])) === JSON.stringify(canon([b.marks, b.arrows]));

/** A picture's text as elements the browser never loads anything for: one set in the page fetches each picture it names. */
const inert = (svg: string): HTMLTemplateElement => {
  const t = document.createElement('template');
  t.innerHTML = svg;
  return t;
};

export class Board {
  private readonly books = new Map<string, BoardBook>();
  /** Pictures by the name their marks give them: what the hub serves each at, or the bytes of one added here. */
  private readonly hrefs = new Map<string, string>();
  /** Pictures added here that the hub does not hold yet. */
  private readonly files = new Map<string, string>();
  private readonly lives = new Map<string, SVGForeignObjectElement>();
  private preview: readonly BoardOp[] | undefined;
  private drawing = false;
  private stale = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending: Promise<boolean> | undefined;
  /** Hears each picture this board put on the stage, and why a save was refused. */
  onDrawn: (() => void) | undefined;
  onRefused: ((why: string) => void) | undefined;

  constructor(private readonly app: App, private readonly host: BoardHost) {
    for (const v of app.bundle.views) if (v.board) this.harvest(v);
    addEventListener('pagehide', () => this.leave(), { signal: alive() });
    const fresh = setInterval(() => document.hidden || this.refresh(), FRESH_MS);
    document.addEventListener('visibilitychange', () => document.hidden || this.refresh(), { signal: alive() });
    atEnd(() => {
      clearInterval(fresh);
      this.leave();
    });
  }

  /** The whiteboard on the stage, as the hub last drew it. */
  get view(): (BundleView & { readonly board: NonNullable<BundleView['board']> }) | undefined {
    const { view } = this.app.context;
    return view?.board && !view.away ? (view as BundleView & { readonly board: NonNullable<BundleView['board']> }) : undefined;
  }

  private book(view: BundleView): BoardBook {
    let b = this.books.get(view.id);
    if (!b) this.books.set(view.id, (b = new BoardBook(this.app.bundle.version ?? this.app.bundle.hub?.version, { marks: view.board!.marks, arrows: view.board!.arrows })));
    return b;
  }

  /** The board as this person has it now. */
  get now(): BoardState {
    return this.view ? this.book(this.view).now : { marks: [], arrows: [] };
  }

  mark(id: string): BoardMark | undefined {
    return this.now.marks.find((m) => m.id === id);
  }

  // ---- What a hand does ----

  act(ops: readonly BoardOp[]): void {
    const view = this.view;
    if (!view || !ops.length) return;
    this.preview = undefined;
    this.book(view).act(ops);
    void this.draw();
    this.later();
  }

  undo(): void {
    if (!this.view || !this.book(this.view).undo()) return;
    void this.draw();
    this.later();
  }

  /** Shows acts a hand has not let go of yet; none puts the board back as it was. */
  show(ops: readonly BoardOp[] | undefined): void {
    this.preview = ops;
    void this.draw();
  }

  /** Holds a picture's bytes, a data URL, until the acts that name it are saved. */
  hold(name: string, data: string): void {
    this.files.set(name, data);
    this.hrefs.set(name, data);
  }

  // ---- The picture ----

  private async draw(): Promise<void> {
    this.stale = true;
    if (this.drawing) return;
    this.drawing = true;
    while (this.stale) {
      this.stale = false;
      const view = this.view;
      if (!view) break;
      const board = this.preview ? applyBoard(this.book(view).now, this.preview) : this.book(view).now;
      const pic = await this.app.shaper.drawBoard(view, board);
      // No picture: a newer bundle took the engine away, and draws again with its own.
      if (!pic) continue;
      const shown = this.dressed(pic, board.marks);
      this.app.shaper.held.set(view.id, shown);
      const now = this.view;
      if (now?.id !== view.id) continue;
      const selected = this.app.context.node?.id;
      this.app.showDraft(withPicture(now, shown));
      if (selected !== undefined) this.app.select(selected);
      this.onDrawn?.();
    }
    this.drawing = false;
  }

  /** The engine names a picture's file; the page knows where it is. */
  private dressed(pic: BundlePicture, marks: readonly BoardMark[]): BundlePicture {
    if (!marks.some((m) => m.picture !== undefined)) return pic;
    const el = inert(pic.svg);
    for (const i of el.content.querySelectorAll('image')) {
      const name = i.getAttribute('href') ?? '';
      i.setAttribute('href', this.hrefs.get(name) ?? (/^(https?:|data:)/.test(name) ? name : CLEAR));
    }
    return { ...pic, svg: el.innerHTML };
  }

  /** Learns where the hub serves each picture from the picture it drew. */
  private harvest(view: BundleView): void {
    if (!view.board?.marks.some((m) => m.picture !== undefined)) return;
    const { content } = inert(view.svg);
    for (const m of view.board.marks) {
      const href = m.picture === undefined ? null : content.querySelector(`.v-box[data-id="${CSS.escape(m.id)}"] image`)?.getAttribute('href');
      if (href) this.hrefs.set(m.picture!, href);
    }
  }

  // ---- What the hub says ----

  /** A newer version is drawn. What this person did since stays over it until the hub's own picture shows it too. */
  onBundle(bundle: Bundle): void {
    for (const view of bundle.views) {
      if (!view.board) continue;
      this.harvest(view);
      const book = this.books.get(view.id);
      if (!book) continue;
      book.learn(bundle.version ?? bundle.hub?.version, view.board);
      const held = this.app.shaper.held.get(view.id)?.board;
      const caught = book.settled && !this.preview && same(book.now, view.board);
      if (caught) this.app.shaper.held.delete(view.id);
      if (this.view?.id !== view.id) continue;
      if (!caught) void this.draw();
      else if (held && !same(held, view.board)) this.app.showDraft(undefined);
    }
  }

  /** The text of a version still being drawn is here: the board shows it now. */
  kitCame(version: string, kit: LayoutKit): void {
    for (const v of kit.boards ?? []) {
      const view = this.app.bundle.views.find((x) => x.id === v.id && x.board);
      if (!view) continue;
      const book = this.book(view);
      const before = book.now;
      book.learn(version, { marks: v.marks, arrows: v.arrows });
      if (this.view?.id === view.id && !same(before, book.now)) void this.draw();
    }
  }

  /** The hub changed the board itself, making notes into work or a diagram. */
  took(r: BoardActed): void {
    if (!this.view || r.version === undefined || !r.board) return;
    this.host.own(r.version);
    this.book(this.view).saved(r.version, undefined, r.board);
    void this.draw();
  }

  // ---- Saving ----

  private later(ms = REST_MS): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  /** Saves everything done so far; answers whether the hub has it all. */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    while (this.sending) await this.sending;
    this.sending = this.send();
    try {
      return await this.sending;
    } finally {
      this.sending = undefined;
    }
  }

  private async send(): Promise<boolean> {
    for (const [id, book] of this.books) {
      for (let ops = book.take(); ops; ops = book.take()) {
        const names = [...this.files.keys()].filter((n) => ops!.some((o) => o.op === 'add' && o.mark.picture === n));
        try {
          const r = await this.host.client.board(id, ops, Object.fromEntries(names.map((n) => [n, this.files.get(n)!])));
          this.host.own(r.version.id);
          for (const n of names) this.files.delete(n);
          book.saved(r.version.id, r.version.parent, r.board);
        } catch (err) {
          const refused = err instanceof HubError && err.status < 500 && err.status !== 429 && err.status !== 409;
          book.failed(refused);
          if (!refused) {
            this.host.say('The board is not saved yet. Trying again.', 'warn');
            this.later(RETRY_MS);
            return false;
          }
          const why = err instanceof Error ? err.message : 'The change was not saved.';
          this.host.say(why, 'error');
          this.onRefused?.(why);
          void this.draw();
          return false;
        }
      }
    }
    return true;
  }

  /** The page goes away: what the hub has not said it took is sent once more, which changes nothing twice. */
  private leave(): void {
    clearTimeout(this.timer);
    for (const [id, book] of this.books) {
      const ops = book.unsaved;
      if (ops.length) void this.host.client.board(id, ops, Object.fromEntries(this.files), true).catch(() => undefined);
    }
  }

  // ---- What is live on it ----

  /** Puts each item a note became, and each thing embedded, in its place on the picture just drawn. */
  dress(): void {
    const { drawn } = this.app.context;
    const svg = this.app.main.querySelector<SVGSVGElement>('.v-stage > svg');
    if (!drawn?.board || !svg) return;
    for (const m of drawn.board.marks) {
      const address = m.item ?? m.embed;
      if (address === undefined) continue;
      const g = svg.querySelector<SVGGElement>(`.v-box[data-id="${CSS.escape(m.id)}"]`);
      const b = drawn.boxes.find((x) => x.id === m.id);
      if (!g || !b || g.querySelector('.v-board-live')) continue;
      const key = `${drawn.id} ${m.id} ${m.item === undefined ? 'embed' : 'item'} ${address}`;
      let live = this.lives.get(key);
      if (!live) this.lives.set(key, (live = this.live(m, address)));
      const { note } = RULES.board;
      const at = m.item === undefined ? { x: 0, y: 0, width: b.w, height: b.h } : { x: note.pad, y: b.h - note.foot, width: b.w - note.pad * 2, height: note.foot };
      for (const [k, v] of Object.entries(at)) live.setAttribute(k, String(v));
      const title = live.querySelector<HTMLElement>('figure');
      if (title) title.dataset['caption'] = m.title ?? '';
      g.classList.add('v-board-has-live');
      g.append(live);
    }
  }

  private live(m: BoardMark, address: string): SVGForeignObjectElement {
    const el = document.createElementNS(SVG, 'foreignObject') as SVGForeignObjectElement;
    el.setAttribute('class', 'v-board-live');
    // Inside the picture the live thing wears the picture's look, which the page tints whole.
    const look = h('div');
    look.dataset['theme'] = this.app.bundle.theme === 'dark' ? 'dark' : 'light';
    if (m.item !== undefined) {
      const a = h('a', 'v-work-ref');
      a.dataset['item'] = address;
      look.append(a);
    } else {
      const f = h('figure', 'v-embedded', m.title ?? address);
      f.dataset['embed'] = address;
      look.append(f);
    }
    el.append(look);
    return el;
  }

  /** Reads what is live on the stage again: an item moved, or someone came back to the page. */
  refresh(): void {
    const stage = this.view && this.app.main.querySelector<HTMLElement>('.v-stage');
    if (stage?.querySelector('.v-board-live')) this.host.refresh(stage);
  }
}
