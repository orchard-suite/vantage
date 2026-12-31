/**
 * What an author does on a whiteboard (VAN-3056): put a note, a shape,
 * words, a picture, a live thing, or an arrow where they want it, move and
 * size it by hand, write in place, and turn chosen marks into work or into
 * a diagram. The tools stand at the stage's edge, and what may be done with
 * the marks chosen floats over them. Each act shows at once and is saved a
 * moment later; nobody without author access is given any of this.
 */
import { markKind, type BoardMark, type BoardOp, type NamedArrow } from '@vantage/model/resolved';
import { RULES } from '@vantage/layout/style';
import { DRAG_MIN } from './cite-pick.ts';
import type { App } from './app.ts';
import type { Board } from './board.ts';
import { askEmbed, askKind, askTitle, readPicture, type Asked } from './board-forms.ts';
import { chosenButtons, toolButtons, type Menu, type Tool } from './board-bar.ts';
import { wireBoardKeys } from './board-keys.ts';
import { Presses, snap } from './board-press.ts';
import { BoardStage, type Place, type Spot } from './board-stage.ts';
import type { ViewerContext } from './bundle.ts';
import { middleOf } from './cite.ts';
import { h, iconButton } from './dom.ts';
import { floatOn, floatOver, keepPresses, roomOf, stageForm } from './float.ts';
import type { HubClient } from './hub.ts';
import { atEnd } from './life.ts';
import type { StagePick } from './pick.ts';

/** How far a copy lands from what it copies. */
const COPY_STEP = 24;
/** The longest a tap's click comes after the finger lifts. */
const TAP_MS = 500;

export interface BoardHandsHost {
  readonly client: Pick<HubClient, 'kinds' | 'found' | 'boardItems' | 'boardDiagram' | 'itemUrl'>;
  readonly space: string | undefined;
  /** What picks boxes on the stage when no board is being worked on, and the comment picker, which goes first. */
  readonly rest: StagePick;
  readonly picking: () => boolean;
}

/** A new mark's permanent id: short, and never one a board had before. */
const freshId = (kind: string): string => `${kind}-${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;

export class BoardHands implements StagePick {
  private readonly stage: BoardStage;
  private readonly layer = h('div', 'v-hands v-board-layer');
  private readonly tools = h('div', 'v-board-tools');
  private readonly bar = h('div', 'v-hands-bar v-board-bar');
  private readonly say = h('div', 'v-hands-say');
  private readonly rings = h('div');
  private readonly press: Presses;
  private readonly grip = h('div', 'v-board-grip');
  private readonly knob: HTMLButtonElement;
  private readonly hint = h('p', 'v-board-hint', 'Pick a tool, or double-click to write a note');
  private readonly file = h('input');
  private tool: Tool = 'pointer';
  /** The marks chosen, and the arrow, one or the other. */
  private chosen = new Set<string>();
  private arrow: string | undefined;
  private menu: Menu | undefined;
  private hovered: string | undefined;
  private form: { readonly el: HTMLElement; readonly at: () => DOMRect | undefined; readonly end: () => void } | undefined;
  private shifted = false;
  private quiet = false;
  /** A mark the hub put on the board, to bring into sight once it is drawn. */
  private seek: string | undefined;

  constructor(private readonly app: App, private readonly board: Board, private readonly host: BoardHandsHost) {
    this.stage = new BoardStage(app);
    this.press = new Presses({ app, board, stage: this.stage, chosen: () => this.chosen, choose: (ids) => this.choose(ids), place: () => this.place() });
    this.tools.setAttribute('role', 'toolbar');
    this.tools.setAttribute('aria-label', 'Whiteboard');
    this.bar.setAttribute('role', 'toolbar');
    this.say.setAttribute('role', 'status');
    this.knob = iconButton('connect', 'Drag to another mark to draw an arrow', () => undefined, 'v-hands-knob');
    this.knob.tabIndex = -1;
    this.knob.setAttribute('aria-hidden', 'true');
    this.file.type = 'file';
    this.file.accept = 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml';
    this.file.hidden = true;
    this.file.addEventListener('change', () => {
      for (const f of this.file.files ?? []) void this.picture(f, this.stage.centre);
      this.file.value = '';
    });
    this.layer.append(this.hint, this.press.wire, this.rings, this.press.area, this.grip, this.knob, this.bar, this.say, this.tools, this.file);
    app.main.append(this.layer);
    for (const el of [this.bar, this.say, this.tools]) keepPresses(el);
    this.fillTools();

    const main = app.main, over = new AbortController(), life = over.signal;
    atEnd(() => over.abort());
    main.addEventListener('pointerdown', this.pressed, { capture: true, signal: life });
    main.addEventListener('click', this.clicked, { signal: life });
    main.addEventListener('dblclick', this.twice, { capture: true, signal: life });
    main.addEventListener('pointermove', this.moved, { signal: life });
    main.addEventListener('dragover', (e) => this.view && e.dataTransfer?.types.includes('Files') && e.preventDefault(), { signal: life });
    main.addEventListener('drop', (e) => {
      if (!this.view || !e.dataTransfer?.files.length) return;
      e.preventDefault();
      for (const f of e.dataTransfer.files) void this.picture(f, this.stage.spot(e.clientX, e.clientY));
    }, { signal: life });
    this.knob.addEventListener('pointerdown', (e) => {
      const from = this.hovered ?? this.only;
      if (e.button !== 0 || from === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      this.pull(from, e);
    });
    this.grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.only === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      this.press.size(this.only, e);
    });
    wireBoardKeys(this, life);
    const camera = new MutationObserver(() => this.place());
    const stage = main.querySelector('.v-stage');
    if (stage) camera.observe(stage, { attributes: true, attributeFilter: ['style'] });
    stage?.addEventListener('transitionend', () => this.place(), { signal: life });
    atEnd(() => camera.disconnect());
    board.onRefused = (why) => this.tell(why, true);
    this.redrawn();
  }

  /** A board is on the stage and this hand may work on it now. */
  get view(): Board['view'] {
    const c = this.app.root.classList;
    return c.contains('v-editing') || c.contains('v-present') || c.contains('v-citing') || this.host.picking() ? undefined : this.board.view;
  }

  private get only(): string | undefined {
    return this.chosen.size === 1 ? [...this.chosen][0] : undefined;
  }

  private get marks(): BoardMark[] {
    return this.board.now.marks.filter((m) => this.chosen.has(m.id));
  }

  get choosing(): boolean {
    return this.chosen.size > 0 || this.arrow !== undefined;
  }

  // ---- What is chosen ----

  choose(ids: Iterable<string>, arrow?: string): void {
    this.chosen = new Set(ids);
    this.arrow = arrow;
    this.menu = undefined;
    this.say.replaceChildren();
    this.quiet = true;
    // One mark is the page's own selection too: its link, its comments, and presence follow it.
    if (this.app.context.node?.id !== this.only) this.app.select(this.only);
    this.quiet = false;
    this.fill();
  }

  /** The page's selection moved: a link, a search, or a comment chose a mark. */
  context(ctx: ViewerContext): void {
    if (!this.quiet && this.board.view && ctx.node?.id !== this.only && !(this.chosen.size > 1 && !ctx.node)) {
      this.chosen = new Set(ctx.node ? [ctx.node.id] : []);
      this.arrow = undefined;
      this.menu = undefined;
    }
    this.fill();
  }

  /** A new picture is on the stage. What was chosen may be gone from it. */
  redrawn(): void {
    this.layer.hidden = !this.view;
    if (!this.view) return this.close();
    const { marks, arrows } = this.board.now;
    if (!this.form) this.chosen = new Set([...this.chosen].filter((id) => marks.some((m) => m.id === id)));
    if (this.arrow !== undefined && !arrows.some((a) => a.id === this.arrow)) this.arrow = undefined;
    this.hint.hidden = marks.length + arrows.length > 0 || !!this.form;
    this.press.under?.again?.();
    const { seek } = this;
    if (seek !== undefined && this.stage.place(seek)) (this.seek = undefined), this.app.select(seek, false);
    this.fill();
  }

  // ---- Presses ----

  private readonly pressed = (e: PointerEvent): void => {
    const on = e.target instanceof Element ? e.target : undefined;
    if (!this.view || e.button !== 0 || !on?.closest('.v-canvas') || on.closest('a')) return;
    this.shifted = e.shiftKey;
    this.pressAt = { x: e.clientX, y: e.clientY };
    if (this.form && !(this.form.el instanceof HTMLTextAreaElement)) this.form.end();
    const { mark } = this.stage.under(on);
    if (this.tool === 'arrow') return this.take(e, () => this.pull(mark ?? this.stage.spot(e.clientX, e.clientY), e));
    if (this.tool !== 'pointer') return this.take(e, () => this.press.lay(e, (at, drawn) => {
      const { tool } = this;
      this.use('pointer');
      const put = (): void => this.put(tool, at, drawn);
      // A tap presses the canvas once more after it lifts, which would take the words' focus: they open on its click.
      if (e.pointerType === 'touch' && !drawn) this.app.main.addEventListener('click', (c) => (c.stopPropagation(), put()), { capture: true, once: true, signal: AbortSignal.timeout(TAP_MS) });
      else put();
    }));
    if (mark === undefined) return void (e.shiftKey && this.take(e, () => this.press.sweep(e)));
    // A finger on a mark not chosen yet moves the board, as it does anywhere else.
    if (e.pointerType === 'touch' && !this.chosen.has(mark)) return;
    this.take(e, () => this.press.move(mark, e, (dx, dy) => this.nudge(dx, dy)));
  };

  /** The press is this hand's: the board does not pan under it. */
  private take(e: PointerEvent, then: () => void): void {
    e.stopPropagation();
    if (this.form) this.form.end();
    then();
  }

  nudge(dx: number, dy: number): void {
    this.board.act(this.marks.map((m) => ({ op: 'set', id: m.id, to: { at: [m.at[0] + dx, m.at[1] + dy] } })));
  }

  private put(tool: Tool, at: Spot, drawn?: Place): void {
    const { board } = RULES;
    if (tool === 'text') {
      const w = drawn && Math.max(board.min.w, snap(drawn.w));
      return this.write({ id: freshId('text'), at: [snap(drawn?.x ?? at.x), snap((drawn?.y ?? at.y) - (drawn ? 0 : board.text.size))], text: '', ...(w ? { size: [w, board.min.h] as [number, number] } : {}) }, true);
    }
    const own = tool === 'note' ? board.note : board.shape;
    const size = drawn && ([Math.max(board.min.w, snap(drawn.w)), Math.max(board.min.h, snap(drawn.h))] as [number, number]);
    const corner: [number, number] = drawn ? [snap(drawn.x), snap(drawn.y)] : [snap(at.x - own.w / 2), snap(at.y - own.h / 2)];
    const mark: BoardMark = { id: freshId(tool), at: corner, ...(size ? { size } : {}), ...(tool === 'note' ? { note: '' } : { shape: 'rounded' }) };
    this.board.act([{ op: 'add', mark }]);
    this.choose([mark.id]);
    this.write(mark, false);
  }

  private pull(from: string | Spot, e: PointerEvent): void {
    const end = (x: string | Spot): string | [number, number] => (typeof x === 'string' ? x : [snap(x.x), snap(x.y)]);
    this.press.pull(from, e, (to) => {
      this.use('pointer');
      if (to === undefined) return;
      const arrow: NamedArrow = { id: freshId('arrow'), from: end(from), to: end(to) };
      this.board.act([{ op: 'arrow', arrow }]);
      this.choose([], arrow.id);
    });
  }

  private readonly clicked = (e: MouseEvent): void => {
    if (!this.view || this.press.ended || !(e.target instanceof Element) || !e.target.closest('.v-canvas')) return;
    const { mark, arrow } = this.stage.under(e.target);
    if (arrow) this.choose([], arrow);
    // A press that ended a pan is no press on empty board.
    else if (!mark && this.choosing && !this.form && !this.panned(e)) this.choose([]);
  };

  private pressAt: Spot = { x: 0, y: 0 };
  private panned(e: MouseEvent): boolean {
    return Math.hypot(e.clientX - this.pressAt.x, e.clientY - this.pressAt.y) >= DRAG_MIN;
  }

  private readonly twice = (e: MouseEvent): void => {
    if (!this.view || !(e.target instanceof Element) || !e.target.closest('.v-canvas') || e.target.closest('a')) return;
    e.stopPropagation();
    const { mark, arrow } = this.stage.under(e.target);
    if (mark) return this.edit(mark);
    if (arrow) return this.words(arrow);
    this.put('note', this.stage.spot(e.clientX, e.clientY));
  };

  private readonly moved = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' || this.press.under || (e.target instanceof Node && this.knob.contains(e.target))) return;
    const id = this.view ? this.stage.under(e.target).mark : undefined;
    if (id === this.hovered) return;
    this.hovered = id;
    this.place();
  };

  // A press on a mark is this hand's while a board is on the stage; else it belongs to whoever picked boxes before.
  box(id: string): boolean {
    if (!this.view) return this.host.rest.box(id);
    if (this.press.ended) return true;
    if (!this.shifted) this.choose([id]);
    else this.choose(this.chosen.has(id) ? [...this.chosen].filter((x) => x !== id) : [...this.chosen, id]);
    return true;
  }

  spot(x: number, y: number): boolean {
    return this.view ? true : this.host.rest.spot(x, y);
  }

  escape(): boolean {
    if (!this.view) return this.host.rest.escape();
    if (this.press.under) this.press.under.cancel();
    else if (this.form) this.close();
    else if (this.tool !== 'pointer') this.use('pointer');
    else if (this.choosing) this.choose([]);
    else return this.host.rest.escape();
    return true;
  }

  // ---- What is done with what is chosen ----

  use(tool: Tool): void {
    this.tool = tool;
    this.app.root.classList.toggle('v-board-laying', tool !== 'pointer');
    this.fillTools();
  }

  undo(): void {
    this.board.undo();
  }

  all(): void {
    this.choose(this.board.now.marks.map((m) => m.id));
  }

  drop(): void {
    const ids = this.arrow === undefined ? [...this.chosen] : [this.arrow];
    this.choose([]);
    this.board.act([{ op: 'drop', ids }]);
  }

  /** Puts copies beside what they copy, with the arrows that ran between them. */
  copy(marks: readonly BoardMark[] = this.marks, arrows: readonly NamedArrow[] = this.board.now.arrows): void {
    const ids = new Map(marks.map((m) => [m.id, freshId(markKind(m))]));
    // A copy of a note is a note of its own: the item it became stays with the first.
    const ops: BoardOp[] = marks.map(({ item: _, ...m }) => ({ op: 'add', mark: { ...m, id: ids.get(m.id)!, at: [m.at[0] + COPY_STEP, m.at[1] + COPY_STEP] } }));
    for (const a of arrows) {
      const from = typeof a.from === 'string' ? ids.get(a.from) : undefined, to = typeof a.to === 'string' ? ids.get(a.to) : undefined;
      if (from && to) ops.push({ op: 'arrow', arrow: { ...a, id: freshId('arrow'), from, to } });
    }
    this.board.act(ops);
    this.choose(ids.values());
  }

  /** What is chosen, to put on the clipboard: its words, and the marks themselves. */
  get taken(): { readonly words: string; readonly marks: readonly BoardMark[]; readonly arrows: readonly NamedArrow[] } {
    const marks = this.marks;
    return { marks, arrows: this.board.now.arrows, words: marks.map((m) => m.note ?? m.text ?? m.title ?? m.embed ?? '').filter(Boolean).join('\n\n') };
  }

  /** Words pasted on the board become a note where the reader looks. */
  paste(words: string): void {
    const { x, y } = this.stage.centre, { note } = RULES.board;
    const mark: BoardMark = { id: freshId('note'), at: [snap(x - note.w / 2), snap(y - note.h / 2)], note: words };
    this.board.act([{ op: 'add', mark }]);
    this.choose([mark.id]);
  }

  async picture(file: File, at: Spot = this.stage.centre): Promise<void> {
    const id = freshId('picture');
    const p = await readPicture(file, id);
    if (!p) return this.tell('That file is not a picture. Use PNG, JPEG, GIF, WebP, or SVG.', true);
    this.board.hold(p.name, p.data);
    this.board.act([{ op: 'add', mark: { id, at: [snap(at.x - p.size[0] / 2), snap(at.y - p.size[1] / 2)], size: [...p.size], picture: p.name } }]);
    this.choose([id]);
  }

  private set(to: Readonly<Record<string, unknown>>): void {
    this.menu = undefined;
    if (this.arrow === undefined) return this.board.act([...this.chosen].map((id) => ({ op: 'set', id, to })));
    const was = this.board.now.arrows.find((a) => a.id === this.arrow);
    const next = Object.fromEntries(Object.entries({ ...was, ...to }).filter(([, v]) => v !== null && v !== false && v !== ''));
    if (was) this.board.act([{ op: 'arrow', arrow: next as unknown as NamedArrow }]);
  }

  private embed(): void {
    const centre = this.stage.centre, { embed } = RULES.board;
    this.ask(askEmbed(this.host.client, (address, title) => {
      this.close();
      const id = freshId('embed');
      this.board.act([{ op: 'add', mark: { id, at: [snap(centre.x - embed.w / 2), snap(centre.y - embed.h / 2)], embed: address, ...(title === address ? {} : { title }) } }]);
      this.choose([id]);
    }), () => this.stage.screen({ ...centre, w: 0, h: 0 }));
  }

  /** Notes become work: the hub files an item for each, and each note shows its own. */
  private async work(): Promise<void> {
    const notes = this.marks.filter((m) => m.note !== undefined && m.item === undefined).map((m) => m.id);
    const asked = await askKind(this.host.client, notes.length, this.host.space, (kind) => void this.hub(async (view) => {
      const r = await this.host.client.boardItems(view, notes, kind);
      this.board.took(r);
    }, 'Filing the items.')).catch((err: Error) => err.message);
    if (typeof asked === 'string') this.tell(asked, true);
    else this.ask(asked);
  }

  private diagram(): void {
    const marks = [...this.chosen];
    this.ask(askTitle(marks.length, (title) => void this.hub(async (view) => {
      const r = await this.host.client.boardDiagram(view, marks, title);
      this.board.took(r);
      this.choose([(this.seek = r.mark)]);
    }, 'Laying out the diagram.')));
  }

  /** Saves what is done so far, then has the hub do an act on the board. */
  private async hub(act: (view: string) => Promise<void>, says: string): Promise<void> {
    this.close();
    const view = this.view?.id;
    if (view === undefined) return;
    this.tell(says);
    try {
      if (!(await this.board.flush())) return;
      await act(view);
      this.say.replaceChildren();
      this.fill();
    } catch (err) {
      this.tell((err as Error).message, true);
    }
  }

  // ---- Writing in place ----

  /** Opens what a mark says: its own words, or the thing it shows. */
  edit(id: string): void {
    const mark = this.board.mark(id);
    if (!mark) return;
    this.choose([id]);
    if (mark.embed !== undefined || mark.picture !== undefined) return this.name(mark);
    this.write(mark, false);
  }

  private name(mark: BoardMark): void {
    const input = h('input', 'v-input');
    input.value = mark.title ?? '';
    input.placeholder = 'Its name on the board';
    input.setAttribute('aria-label', 'Its name on the board');
    this.ask({ parts: [input], first: input, done: () => (this.close(), this.set({ title: input.value.trim() || null })) });
  }

  private write(mark: BoardMark, fresh: boolean): void {
    this.close();
    const kind = markKind(mark), field = kind === 'note' ? 'note' : 'text';
    const el = h('textarea', `v-board-write ${kind}`);
    el.value = mark[field] ?? '';
    el.setAttribute('aria-label', kind === 'note' ? 'The note' : 'The words');
    const { note, shape, text } = RULES.board;
    const size = kind === 'note' ? note.size : kind === 'shape' ? shape.size : mark.heading ? text.heading : text.size;
    const pad = kind === 'note' ? note.pad : kind === 'shape' ? shape.pad : text.pad;
    const at = (): DOMRect => {
      const w = kind === 'text' && !mark.size ? text.w : 0;
      const p = this.stage.place(mark.id) ?? { x: mark.at[0], y: mark.at[1], w: mark.size?.[0] ?? text.w, h: RULES.board.min.h };
      return this.stage.screen({ ...p, w: Math.max(p.w, w) });
    };
    let over = false;
    const end = (): void => {
      if (over) return;
      over = true;
      const words = el.value.replace(/\s+$/, '');
      this.close();
      if (words === (mark[field] ?? '')) return void (fresh || this.fill());
      if (fresh || (kind === 'text' && !words)) {
        if (!words) return this.drop();
        this.board.act([{ op: 'add', mark: { ...mark, text: words } }]);
        return this.choose([mark.id]);
      }
      this.board.act([{ op: 'set', id: mark.id, to: { [field]: words || (kind === 'note' ? '' : null) } }]);
    };
    el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) (e.preventDefault(), end());
    });
    el.addEventListener('blur', end);
    el.addEventListener('input', () => this.place());
    keepPresses(el);
    el.style.setProperty('--size', String(size));
    el.style.setProperty('--pad', String(pad));
    this.form = { el, at, end };
    this.layer.append(el);
    this.hint.hidden = true;
    this.fill();
    el.focus();
    el.select();
  }

  private words(arrow: string): void {
    const was = this.board.now.arrows.find((a) => a.id === arrow);
    if (!was) return;
    this.choose([], arrow);
    const input = h('input', 'v-input');
    input.value = was.label ?? '';
    input.maxLength = 200;
    input.placeholder = 'What the arrow says';
    input.setAttribute('aria-label', 'What the arrow says');
    this.ask({ parts: [input], first: input, done: () => (this.close(), this.set({ label: input.value.trim() })) });
  }

  // ---- The controls ----

  private ask(a: Asked, at: () => DOMRect | undefined = () => this.anchor()): void {
    this.close();
    const el = stageForm(a.parts, a.done, () => this.close());
    if (a.parts.length > 1) el.classList.add('pair');
    this.form = { el, at, end: () => this.close() };
    this.layer.append(el);
    this.fill();
    a.first.focus();
    if (a.first instanceof HTMLInputElement) a.first.select();
  }

  private close(): void {
    const was = this.form;
    this.form = undefined;
    was?.el.remove();
    if (was) this.fill();
  }

  private tell(text: string, bad = false): void {
    this.say.replaceChildren(h('span', undefined, text));
    this.say.classList.toggle('bad', bad);
    this.place();
  }

  private fillTools(): void {
    this.tools.replaceChildren(...toolButtons(this.tool, { use: (t) => this.use(t), picture: () => this.file.click(), embed: () => this.embed(), undo: () => this.undo() }));
  }

  private fill(): void {
    if (!this.view) return void (this.layer.hidden = true);
    this.layer.hidden = false;
    this.bar.replaceChildren(...(this.form || !this.choosing ? [] : this.acts()));
    this.rings.replaceChildren(...[...this.chosen].map((id) => {
      const el = h('div', 'v-board-ring');
      el.dataset['id'] = id;
      return el;
    }));
    this.app.root.classList.toggle('v-handling', this.choosing || !!this.form);
    this.place();
  }

  private acts(): HTMLElement[] {
    const { marks, only } = this;
    const arrow = this.arrow === undefined ? undefined : this.board.now.arrows.find((a) => a.id === this.arrow);
    const href = only === undefined ? undefined : this.stage.svg?.querySelector<HTMLAnchorElement>(`.v-box[data-id="${CSS.escape(only)}"] .v-board-live a[href]`)?.href;
    this.bar.setAttribute('aria-label', arrow ? 'The arrow chosen' : marks.length === 1 ? 'The mark chosen' : `${marks.length} marks chosen`);
    return chosenButtons({ marks, arrow, menu: this.menu, href }, {
      open: (menu) => {
        this.menu = this.menu === menu ? undefined : menu;
        this.fill();
      },
      set: (to) => this.set(to),
      words: (id) => this.words(id),
      edit: (id) => this.edit(id),
      work: () => void this.work(),
      diagram: () => this.diagram(),
      front: () => this.board.act([{ op: 'front', ids: [...this.chosen] }]),
      drop: () => this.drop(),
    });
  }

  // ---- Where they stand ----

  private boundsOf(ids: Iterable<string>): DOMRect | undefined {
    const all = [...ids].flatMap((id) => {
      const el = this.stage.svg?.querySelector(`.v-box[data-id="${CSS.escape(id)}"] .v-shape`);
      return el ? [el.getBoundingClientRect()] : [];
    });
    if (!all.length) return undefined;
    const [l, t] = [Math.min(...all.map((r) => r.left)), Math.min(...all.map((r) => r.top))];
    return new DOMRect(l, t, Math.max(...all.map((r) => r.right)) - l, Math.max(...all.map((r) => r.bottom)) - t);
  }

  private anchor(): DOMRect | undefined {
    if (this.arrow === undefined) return this.boundsOf(this.chosen);
    const el = this.stage.svg?.querySelector(`.v-edge[data-id="${CSS.escape(this.arrow)}"]`);
    return el ? middleOf(el)?.screen : undefined;
  }

  place(): void {
    if (this.layer.hidden) return;
    const { tools } = this, standing = tools.offsetHeight > tools.offsetWidth;
    const room = { ...roomOf(this.app.main), edge: standing ? tools.offsetLeft + tools.offsetWidth : 0 };
    const at = (el: HTMLElement, r: DOMRect): void => void Object.assign(el.style, { left: `${r.left - room.left}px`, top: `${r.top - room.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    for (const ring of this.rings.children as HTMLCollectionOf<HTMLElement>) {
      const r = this.boundsOf([ring.dataset['id']!]);
      ring.hidden = !r;
      if (r) at(ring, r);
    }
    const anchor = this.anchor();
    floatOver(this.bar, this.press.under ? undefined : anchor, room);
    floatOver(this.say, anchor ?? this.stage.screen({ ...this.stage.centre, w: 0, h: 0 }), room);
    const form = this.form?.at();
    if (this.form && form) {
      if (this.form.el instanceof HTMLTextAreaElement) this.fit(this.form.el, form, at);
      else floatOn(this.form.el, form, room);
    }
    const free = !this.form && !this.press.under && this.tool === 'pointer';
    const only = this.only === undefined ? undefined : this.boundsOf([this.only]);
    this.grip.hidden = !free || !only;
    if (only) Object.assign(this.grip.style, { left: `${only.right - room.left}px`, top: `${only.bottom - room.top}px` });
    const held = this.hovered ?? this.only, side = held === undefined ? undefined : this.boundsOf([held]);
    this.knob.hidden = !free || !side;
    if (side) Object.assign(this.knob.style, { left: `${side.right - room.left}px`, top: `${side.top + side.height / 2 - room.top}px` });
  }

  /** The words being written sit on their mark, as large as the board draws them, and grow with it. */
  private fit(el: HTMLTextAreaElement, r: DOMRect, at: (el: HTMLElement, r: DOMRect) => void): void {
    el.style.setProperty('--k', String(this.stage.scale));
    at(el, r);
    el.style.height = `${Math.max(r.height, el.scrollHeight)}px`;
  }
}
