/**
 * A roadmap as a page of its own (VAN-3036): a pinned bar with the look
 * switch, the timeline's scale, and how fresh it is, and a body that
 * scrolls natively and never shrinks to fit. The same surface stands on a
 * document, in place of the diagram canvas, and on the Work tab. It reads
 * its items from a source, draws again when told they moved, and opens an
 * item in a sheet.
 */
import type { RoadmapLook } from '@vantage/model';
import { isOpen, type RoadmapData, type RoadmapItem } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { recall, remember } from '../storage.ts';
import { renderLanes } from './lanes.ts';
import { renderPath } from './path.ts';
import { fillSheet, type SheetMoves } from './sheet.ts';
import type { Place, RoadmapSource } from './source.ts';
import { RM_CSS } from './styles.ts';
import { renderTimeline, scaleFor, SCALES, type Scale } from './timeline.ts';

export const LOOKS: readonly { readonly id: RoadmapLook; readonly text: string }[] = [
  { id: 'lanes', text: 'Lanes' },
  { id: 'timeline', text: 'Timeline' },
  { id: 'path', text: 'Path' },
];

export interface SurfaceOptions {
  /** The title in the bar: the view's, or the kind's name. */
  readonly title?: string;
  /** Where it opens when this reader has not picked a look here before. */
  readonly look: RoadmapLook;
  /** Where the reader's pick is remembered, per page and view. */
  readonly memory: string;
  /** Cards carry a checkbox for the page's acts on many items. */
  readonly pick?: boolean;
  /** The page picks the look with its own tabs: the surface shows no switch and keeps no look of its own. */
  readonly fixed?: boolean;
  /** Told when the reader picks another look, so a page can keep it in its address. */
  readonly onLook?: (look: RoadmapLook) => void;
}

function css(): void {
  if (document.getElementById('rm-css')) return;
  const style = h('style', undefined, RM_CSS);
  style.id = 'rm-css';
  document.head.appendChild(style);
}

const ago = (ms: number): string => {
  const m = Math.round(ms / 60_000);
  return m < 1 ? 'Updated just now' : m < 60 ? `Updated ${m} min ago` : `Updated ${Math.round(m / 60)} h ago`;
};

export class RoadmapSurface {
  readonly el: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly body: HTMLElement;
  private readonly sheet: HTMLElement;
  private readonly error: HTMLElement;
  private readonly fresh: HTMLElement;
  private readonly counts: HTMLElement;
  private data: RoadmapData | undefined;
  private look: RoadmapLook;
  private scale: Scale | undefined;
  private readonly shelves = new Set<string>();
  private readAt = 0;
  private reading = 0;
  private openKey: string | undefined;
  private readonly ticker: ReturnType<typeof setInterval>;

  constructor(
    private readonly source: RoadmapSource,
    private readonly opts: SurfaceOptions,
  ) {
    css();
    this.el = h('div', 'rm');
    this.bar = h('div', 'rm-bar');
    const title = h('div', 'rm-title');
    this.counts = h('span');
    title.append(h('b', undefined, opts.title ?? 'Roadmap'), this.counts);
    this.fresh = h('span', 'rm-fresh', 'Reading');
    this.bar.appendChild(title);
    this.error = h('p', 'rm-error');
    this.error.hidden = true;
    this.error.setAttribute('role', 'alert');
    this.body = h('div', 'rm-body');
    this.sheet = h('aside', 'rm-sheet');
    this.sheet.hidden = true;
    this.sheet.setAttribute('aria-label', 'Item');
    this.el.append(this.bar, this.error, this.body, this.sheet);
    const kept = recall(opts.memory);
    this.look = opts.fixed ? opts.look : (LOOKS.find((l) => l.id === kept)?.id ?? opts.look);
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.sheet.hidden) this.closeSheet();
    });
    // How fresh it reads, in words; only the words change, nothing moves.
    this.ticker = setInterval(() => this.readAt && (this.fresh.textContent = ago(Date.now() - this.readAt)), 30_000);
  }

  /** Stops it: no more words on how fresh it reads, and a read in flight is dropped. */
  close(): void {
    clearInterval(this.ticker);
    this.reading++;
  }

  /** Reads the items and draws them; a read that a newer one overtook is dropped. */
  async load(): Promise<void> {
    const n = ++this.reading;
    try {
      const data = await this.source.read();
      if (n !== this.reading) return;
      this.data = data;
      this.readAt = Date.now();
      this.error.hidden = true;
      this.draw();
    } catch (err) {
      if (n !== this.reading) return;
      this.say(err instanceof Error ? err.message : 'The items could not be read.');
    }
  }

  private say(text: string): void {
    this.error.textContent = text;
    this.error.hidden = false;
    this.fresh.textContent = 'Not current';
  }

  private draw(): void {
    const data = this.data;
    if (!data) return;
    this.bar.querySelectorAll(':scope > .rm-seg, :scope > .rm-fresh').forEach((x) => x.remove());
    if (!this.opts.fixed) this.bar.appendChild(this.seg('Show as', LOOKS, this.look, (id) => this.pick(id)));
    if (this.look === 'timeline') {
      this.scale ??= scaleFor(data);
      this.bar.appendChild(this.seg('Scale', SCALES, this.scale, (id) => ((this.scale = id), this.draw())));
    }
    this.fresh.textContent = ago(Date.now() - this.readAt);
    this.bar.appendChild(this.fresh);
    const by = new Map<string, number>();
    for (const i of data.items) if (i.class === 'not-started' || i.class === 'in-progress') by.set(i.lane, (by.get(i.lane) ?? 0) + 1);
    this.counts.textContent = data.lanes.filter((l) => by.get(l.id)).map((l) => `${by.get(l.id)} ${l.text.toLowerCase()}`).join(' · ') || 'Nothing open';
    const keep = { left: this.body.scrollLeft, top: this.body.scrollTop };
    const host = { data, item: (k: string) => this.item(k) };
    const content =
      this.look === 'lanes'
        ? renderLanes({ ...host, shelves: this.shelves, pick: this.opts.pick === true, place: (k, lane, place) => void this.place(k, data.byHorizon ? lane : undefined, place), redraw: () => this.draw() })
        : this.look === 'timeline'
          ? renderTimeline({ ...host, scale: this.scale ?? scaleFor(data) }, this.body)
          : renderPath(host);
    this.body.replaceChildren(content);
    if (this.look !== 'timeline') Object.assign(this.body, { scrollLeft: keep.left, scrollTop: keep.top });
    if (this.openKey) this.item(this.openKey);
  }

  private seg<T extends string>(label: string, options: readonly { readonly id: T; readonly text: string }[], on: T, pick: (id: T) => void): HTMLElement {
    const seg = h('div', 'rm-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', label);
    for (const o of options) {
      const b = h('button', undefined, o.text);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(o.id === on));
      b.addEventListener('click', () => pick(o.id));
      seg.appendChild(b);
    }
    return seg;
  }

  private pick(look: RoadmapLook): void {
    this.look = look;
    remember(this.opts.memory, look);
    this.opts.onLook?.(look);
    this.body.scrollTo(0, 0);
    this.draw();
  }

  private item(key: string): void {
    const i = this.data?.items.find((x) => x.key === key);
    if (!i || !this.data) return this.closeSheet();
    this.openKey = key;
    fillSheet(this.sheet, i, this.data, () => this.closeSheet(), this.movesOf(i));
  }

  /** For a person who writes the workspace: up and down among the open items of its lane, and to another horizon. */
  private movesOf(i: RoadmapItem): SheetMoves | undefined {
    const data = this.data;
    if (!data?.author || !isOpen(i)) return undefined;
    const lane = data.items.filter((x) => x.lane === i.lane && isOpen(x));
    const n = lane.findIndex((x) => x.key === i.key);
    const before = lane[n - 1];
    const after = lane[n + 1];
    return {
      ...(before ? { up: () => void this.place(i.key, undefined, { before: before.key }) } : {}),
      ...(after ? { down: () => void this.place(i.key, undefined, { after: after.key }) } : {}),
      lanes: data.byHorizon ? data.lanes.filter((l) => l.id !== i.lane).map((l) => ({ text: l.text, go: () => void this.place(i.key, l.id, 'last') })) : [],
    };
  }

  private closeSheet(): void {
    this.openKey = undefined;
    this.sheet.hidden = true;
  }

  private async place(key: string, lane: string | undefined, place: Place): Promise<void> {
    const why = await this.source.place(key, lane, place, this.data?.lineup);
    if (why) return this.say(why);
    await this.load();
  }
}
