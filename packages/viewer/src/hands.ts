/**
 * What an author does on the picture itself: rename a box where it is
 * drawn, drag from one box to another to link them, and take a box or a
 * link out. Each act goes to the hub as an edit of the YAML and says
 * nothing of where a thing sits: the engine lays the view out again
 * (VAN-3056). The controls sit over the selected box or line and follow the
 * camera; nobody without author access is given any of them.
 */
import type { App } from './app.ts';
import type { BundleBox, BundleEdge, BundleView, ViewerContext } from './bundle.ts';
import { middleOf } from './cite.ts';
import { DRAG_MIN } from './cite-pick.ts';
import { h, iconButton } from './dom.ts';
import type { Cited } from './hub.ts';
import { atEnd } from './life.ts';
import { innermost, type StagePick } from './pick.ts';
import { askRemoval } from './remove-dialog.ts';
import type { SteerAction } from './steer-actions.ts';

export interface HandsHost {
  /** Saves one act; resolves to why it was refused, or nothing when it was saved. */
  readonly send: (action: SteerAction) => Promise<string | undefined>;
  readonly cited: (of: { readonly box: string } | { readonly view: string; readonly arrows: readonly string[]; readonly folded: readonly string[] }) => Promise<Cited>;
  /** What else picks boxes on the stage, asked when no link is being drawn. */
  readonly picker: StagePick;
}

/** The space between a box and the controls over it, and the least room they keep to the stage's edge. */
const GAP = 8;

/** Whether one box holds the other, which the picture shows by drawing it inside. */
function nested(boxes: readonly BundleBox[], a: string, b: string): boolean {
  const parent = new Map(boxes.map((x) => [x.id, x.parentId]));
  const holds = (outer: string, inner: string): boolean => {
    for (let c = parent.get(inner); c !== undefined; c = parent.get(c)) if (c === outer) return true;
    return false;
  };
  return a === b || holds(a, b) || holds(b, a);
}

/** A box an import brings is named with its document's prefix, and is changed there. */
const imported = (id: string): boolean => id.includes('.');

export class Hands implements StagePick {
  private readonly layer = h('div', 'v-hands');
  private readonly bar = h('div', 'v-hands-bar');
  private readonly knob: HTMLButtonElement;
  private readonly say = h('div', 'v-hands-say');
  private readonly wire: SVGSVGElement;
  private readonly wirePath: SVGPathElement;
  private readonly aim = h('div', 'v-hands-aim');
  private line: BundleEdge | undefined;
  private hovered: string | undefined;
  /** The box a link is being drawn from. */
  private from: string | undefined;
  private dragging = false;
  private form: { readonly el: HTMLFormElement; readonly over: () => DOMRect | undefined } | undefined;
  private down: { x: number; y: number } | undefined;

  constructor(private readonly app: App, private readonly host: HandsHost) {
    this.bar.setAttribute('role', 'toolbar');
    this.knob = iconButton('connect', 'Drag to another box to link them', () => undefined, 'v-hands-knob');
    // The Link button is the same act for a keyboard; the handle is for a pointer.
    this.knob.tabIndex = -1;
    this.knob.setAttribute('aria-hidden', 'true');
    this.say.setAttribute('role', 'status');
    this.wire = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.wire.setAttribute('class', 'v-hands-wire');
    this.wirePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    this.wire.append(this.wirePath);
    this.layer.append(this.wire, this.aim, this.knob, this.bar, this.say);
    this.area.append(this.layer);
    for (const el of [this.bar, this.say]) for (const t of ['click', 'pointerdown', 'dblclick']) el.addEventListener(t, (e) => e.stopPropagation());

    const main = app.main;
    main.addEventListener('pointerdown', this.pressed, true);
    main.addEventListener('click', this.clicked);
    main.addEventListener('pointermove', this.moved);
    this.knob.addEventListener('pointerdown', this.grab);
    this.knob.addEventListener('click', (e) => e.stopPropagation());
    this.knob.addEventListener('dblclick', (e) => e.stopPropagation());
    // The stage moves by its style: a pan, a zoom, a glide. Its picture moves as it is laid out again.
    const camera = new MutationObserver(() => this.place());
    const stage = this.stage;
    if (stage) camera.observe(stage, { attributes: true, attributeFilter: ['style'] });
    const settled = (): void => this.place();
    stage?.addEventListener('transitionend', settled);
    atEnd(() => {
      camera.disconnect();
      stage?.removeEventListener('transitionend', settled);
      main.removeEventListener('pointerdown', this.pressed, true);
      main.removeEventListener('click', this.clicked);
      main.removeEventListener('pointermove', this.moved);
    });
    this.context(app.context);
  }

  private get area(): HTMLElement {
    return this.stage?.closest<HTMLElement>('.v-area') ?? this.app.main;
  }

  private get stage(): HTMLElement | null {
    return this.app.main.querySelector<HTMLElement>('.v-stage');
  }

  /** The view an act writes to: a relation view of this document, drawn as it is saved. */
  private get view(): BundleView | undefined {
    const { view, drawn } = this.app.context;
    return view && drawn && view.kind === 'relation' && !view.away && !this.app.root.classList.contains('v-editing') ? view : undefined;
  }

  private get boxes(): readonly BundleBox[] {
    return this.app.context.drawn?.boxes ?? [];
  }

  private boxEl(id: string): Element | null {
    return this.stage?.querySelector(`:scope > svg .v-box[data-id="${CSS.escape(id)}"]`) ?? null;
  }

  private boxRect(id: string): DOMRect | undefined {
    return (this.boxEl(id)?.querySelector('.v-shape') ?? this.boxEl(id))?.getBoundingClientRect();
  }

  // ---- What is selected ----

  /** The selection moved, or the picture was drawn again: the controls follow it. */
  context(ctx: ViewerContext): void {
    const from = this.from;
    if (from !== undefined && !this.dragging && ctx.node && ctx.node.id !== from) return this.offer(from, ctx.node.id);
    if (!this.form) this.say.replaceChildren();
    this.line = undefined;
    this.fill();
  }

  /** A new picture is on the stage. What was held may be gone from it. */
  redrawn(): void {
    if (this.from !== undefined && !this.boxEl(this.from)) this.stop();
    if (this.line) {
      const id = this.line.id;
      this.line = this.app.context.drawn?.edges.find((e) => e.id === id);
    }
    this.fill();
  }

  private readonly pressed = (e: PointerEvent): void => void (this.down = { x: e.clientX, y: e.clientY });

  private readonly clicked = (e: MouseEvent): void => {
    if (!this.view || this.from !== undefined || (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) >= DRAG_MIN)) return;
    const id = e.target instanceof Element ? e.target.closest('.v-stage > svg .v-edge')?.getAttribute('data-id') : undefined;
    const edge = this.app.context.drawn?.edges.find((x) => x.id === id);
    if (!edge) return;
    this.say.replaceChildren();
    this.line = edge;
    this.fill();
  };

  /** The controls for what is selected now. */
  private fill(): void {
    const view = this.view;
    const node = view && this.app.context.node;
    const edge = view && this.line;
    const acts: HTMLElement[] = [];
    if (this.from === undefined && !this.form) {
      if (edge) acts.push(iconButton('trash', 'Take this link out', () => this.removeLine(view, edge), 'v-btn v-quiet', 'Remove link'));
      else if (node) {
        const own = !imported(node.id);
        if (own) acts.push(iconButton('pen', 'Rename this box', () => this.rename(node), 'v-btn v-quiet', 'Rename'));
        acts.push(iconButton('connect', 'Link this box to another', () => this.start(node.id), 'v-btn v-quiet', 'Link'));
        if (own) acts.push(iconButton('trash', 'Take this box out', () => this.removeBox(node), 'v-btn v-quiet', 'Remove'));
      }
    }
    this.bar.setAttribute('aria-label', edge ? 'Edit the selected link' : `Edit ${node?.name ?? 'the selected box'}`);
    this.bar.replaceChildren(...acts);
    // The controls sit where a hovered box's words would, which its details already say.
    this.app.root.classList.toggle('v-handling', acts.length > 0 || !!this.form || this.from !== undefined);
    this.place();
  }

  // ---- Where the controls sit ----

  private anchor(): DOMRect | undefined {
    if (this.form) return this.form.over();
    if (this.line) {
      const el = this.stage?.querySelector(`:scope > svg .v-edge[data-id="${CSS.escape(this.line.id)}"]`);
      return el ? middleOf(el)?.screen : undefined;
    }
    const id = this.from ?? this.app.context.node?.id;
    return id === undefined ? undefined : this.boxRect(id);
  }

  /** The stage left to the controls: what the details beside the picture do not cover. */
  private room(): { left: number; top: number; width: number; height: number } {
    const area = this.area.getBoundingClientRect();
    const panel = this.area.querySelector('.v-panel.show')?.getBoundingClientRect();
    const beside = panel && panel.left - area.left > area.width / 3 ? panel.left - area.left : area.width;
    return { left: area.left, top: area.top, width: beside, height: area.height };
  }

  private place(): void {
    const room = this.room();
    const at = this.view ? this.anchor() : undefined;
    const middle = (el: HTMLElement, r: DOMRect): number => Math.max(GAP, Math.min(r.left + r.width / 2 - room.left - el.offsetWidth / 2, room.width - el.offsetWidth - GAP));
    const float = (el: HTMLElement): void => {
      el.hidden = !at || !el.childElementCount;
      if (!at || el.hidden) return;
      let left = middle(el, at);
      let top = at.top - room.top - el.offsetHeight - GAP;
      // No room over it: beside it, or inside the top of a box too wide to sit beside.
      if (top < GAP) {
        const right = at.right - room.left + GAP;
        top = Math.max(GAP, at.top - room.top + GAP);
        if (right + el.offsetWidth + GAP <= room.width) left = right;
      }
      Object.assign(el.style, { left: `${left}px`, top: `${top}px` });
    };
    float(this.bar);
    float(this.say);
    const over = this.form?.over();
    if (this.form && over) {
      const el = this.form.el;
      const top = Math.max(GAP, Math.min(over.top + over.height / 2 - room.top - el.offsetHeight / 2, room.height - el.offsetHeight - GAP));
      Object.assign(el.style, { left: `${middle(el, over)}px`, top: `${top}px` });
    }
    const held = this.hovered ?? this.app.context.node?.id;
    const box = this.view && !this.form && this.from === undefined && held !== undefined ? this.boxRect(held) : undefined;
    this.knob.hidden = !box;
    if (box) Object.assign(this.knob.style, { left: `${box.right - room.left}px`, top: `${box.top + box.height / 2 - room.top}px` });
  }

  // ---- Rename ----

  private rename(box: BundleBox): void {
    const input = h('input', 'v-input');
    input.value = box.name;
    input.maxLength = 200;
    input.setAttribute('aria-label', `New name for ${box.name}`);
    const name = (): DOMRect | undefined => this.boxEl(box.id)?.querySelector('.v-name')?.getBoundingClientRect();
    this.open([input], name, () => {
      const to = input.value.trim();
      this.close();
      if (to && to !== box.name) void this.send({ kind: 'rename', node: box.id, name: to });
      else this.fill();
    });
    input.style.width = `${Math.max(180, (name()?.width ?? 0) + 48)}px`;
    this.place();
    input.select();
  }

  // ---- Link ----

  private start(from: string): void {
    this.from = from;
    this.tell('Press the box it goes to. Esc stops.');
    this.app.root.classList.add('v-linking');
    this.fill();
  }

  /** Ends a link that is being drawn, and any form that is open. */
  private stop(): void {
    this.from = undefined;
    this.dragging = false;
    this.app.root.classList.remove('v-linking');
    this.wire.classList.remove('show');
    this.aim.classList.remove('show');
    this.say.replaceChildren();
    this.close();
    this.fill();
  }

  private canLink(from: string, to: string | undefined): to is string {
    return to !== undefined && !nested(this.boxes, from, to);
  }

  /** Both ends are known: asks for the words on the link, over the box it goes to. */
  private offer(from: string, to: string): void {
    const name = (id: string): string => this.boxes.find((b) => b.id === id)?.name ?? id;
    const view = this.view;
    if (!view) return this.stop();
    if (!this.canLink(from, to)) return this.tell(`${name(from)} and ${name(to)} sit one inside the other. Press another box, or Esc.`);
    this.stop();
    const input = h('input', 'v-input');
    input.maxLength = 200;
    input.placeholder = 'calls, reads, sends';
    input.setAttribute('aria-label', `What ${name(from)} does to ${name(to)}`);
    const add = h('button', 'btn primary sm', 'Add link');
    add.type = 'submit';
    add.disabled = true;
    input.addEventListener('input', () => (add.disabled = !input.value.trim()));
    this.open([h('span', 'v-hands-ends', `${name(from)} → ${name(to)}`), input, add], () => this.boxRect(to), () => {
      const label = input.value.trim();
      if (!label) return;
      this.close();
      void this.send({ kind: 'link', view: view.id, from, to, label });
    });
    this.form?.el.classList.add('pair');
    this.place();
    input.focus();
  }

  private readonly grab = (e: PointerEvent): void => {
    const from = this.hovered ?? this.app.context.node?.id;
    if (e.button !== 0 || from === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    this.from = from;
    this.dragging = true;
    this.say.replaceChildren();
    this.app.root.classList.add('v-linking');
    this.fill();
    const life = new AbortController();
    const end = (): void => {
      life.abort();
      this.dropped = undefined;
      this.stop();
    };
    this.dropped = end;
    window.addEventListener('pointermove', (m) => this.pull(from, m), { signal: life.signal });
    window.addEventListener('pointercancel', end, { signal: life.signal });
    window.addEventListener('pointerup', (u) => {
      const to = this.under(u);
      end();
      if (this.canLink(from, to)) this.offer(from, to);
    }, { signal: life.signal });
  };

  /** Ends the drag under way. */
  private dropped: (() => void) | undefined;

  private under(e: PointerEvent): string | undefined {
    const ctm = this.stage?.querySelector<SVGSVGElement>(':scope > svg')?.getScreenCTM();
    if (!ctm) return undefined;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return innermost(this.boxes, p.x, p.y)?.id;
  }

  /** The line from the box to the pointer, and the box it would reach. */
  private pull(from: string, e: PointerEvent): void {
    const area = this.area.getBoundingClientRect();
    const box = this.boxRect(from);
    if (!box) return this.dropped?.();
    // From the box's edge, on the side the pointer is.
    const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2];
    const [dx, dy] = [e.clientX - cx, e.clientY - cy];
    const out = Math.min(1, box.width / 2 / Math.abs(dx || 1), box.height / 2 / Math.abs(dy || 1));
    this.wirePath.setAttribute('d', `M${cx + dx * out - area.left} ${cy + dy * out - area.top}L${e.clientX - area.left} ${e.clientY - area.top}`);
    this.wire.classList.add('show');
    const to = this.under(e);
    const r = this.canLink(from, to) ? this.boxRect(to) : undefined;
    this.aim.classList.toggle('show', !!r);
    if (r) Object.assign(this.aim.style, { left: `${r.left - area.left}px`, top: `${r.top - area.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  }

  private readonly moved = (e: PointerEvent): void => {
    if (this.dragging || e.pointerType === 'touch' || !(e.target instanceof Element)) return;
    // The handle hangs off the box's edge: on it, the box is still the one pointed at.
    if (this.knob.contains(e.target)) return;
    const id = this.view && !this.form ? (e.target.closest('.v-stage > svg .v-box')?.getAttribute('data-id') ?? undefined) : undefined;
    if (id === this.hovered) return;
    this.hovered = id;
    this.place();
  };

  // A press on the stage while a link is being drawn is its other end; else it belongs to whoever picked boxes before.
  box(id: string): boolean {
    if (this.from === undefined) return this.host.picker.box(id);
    this.offer(this.from, id);
    return true;
  }

  spot(x: number, y: number): boolean {
    return this.from !== undefined || this.host.picker.spot(x, y);
  }

  escape(): boolean {
    if (this.dropped) return (this.dropped(), true);
    if (this.from === undefined && !this.form) return this.host.picker.escape();
    this.stop();
    return true;
  }

  // ---- Remove ----

  private removeBox(box: BundleBox): void {
    askRemoval({ title: `Remove ${box.name}?`, act: 'Remove box', cited: this.host.cited({ box: box.id }), go: () => void this.send({ kind: 'remove', node: box.id }) });
  }

  private removeLine(view: BundleView, edge: BundleEdge): void {
    const folded = this.boxes.filter((b) => b.kind === 'collapsed').map((b) => b.id);
    askRemoval({ title: 'Remove this link?', act: 'Remove link', cited: this.host.cited({ view: view.id, arrows: edge.members, folded }), go: (links) => void this.send({ kind: 'unlink', view: view.id, links }) });
  }

  // ---- Forms and words ----

  private open(parts: readonly HTMLElement[], over: () => DOMRect | undefined, done: () => void): void {
    this.close();
    const el = h('form', 'v-hands-form');
    el.append(...parts);
    el.addEventListener('submit', (e) => (e.preventDefault(), done()));
    el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') this.stop();
    });
    for (const t of ['click', 'pointerdown', 'dblclick']) el.addEventListener(t, (e) => e.stopPropagation());
    this.form = { el, over };
    this.layer.append(el);
    this.fill();
  }

  private close(): void {
    const el = this.form?.el;
    this.form = undefined;
    el?.remove();
  }

  private tell(text: string, bad = false): void {
    this.say.replaceChildren(h('span', undefined, text));
    this.say.classList.toggle('bad', bad);
    this.place();
  }

  private async send(action: SteerAction): Promise<void> {
    this.fill();
    this.tell('Saving. The picture draws again.');
    const refused = await this.host.send(action);
    if (refused === undefined) this.say.replaceChildren();
    else this.tell(refused, true);
    this.fill();
  }
}
