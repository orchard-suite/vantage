/**
 * A roadmap view on the stage (VAN-3036). Its picture is never in the
 * bundle: the stage asks the hub for the kind's items as this reader may
 * see them, places and draws them here in the look the reader picked, and
 * draws again when the live stream says the kind's items moved. A card or
 * a shelf opens in place; an item's key opens its page.
 */
import type { RoadmapLook } from '@vantage/model';
import type { RoadmapData } from '@vantage/layout/core';
import { roadmapPicture } from '@vantage/render/engine';
import type { BundlePicture, BundleView } from './bundle.ts';
import { button, h } from './dom.ts';
import { HubError, type HubClient } from './hub.ts';
import { recall, remember } from './storage.ts';
import { activateOnKey } from './a11y.ts';

const LOOKS: readonly { readonly id: RoadmapLook; readonly text: string }[] = [
  { id: 'lanes', text: 'Lanes' },
  { id: 'timeline', text: 'Timeline' },
  { id: 'path', text: 'Path' },
];

/** What the roadmap needs from the viewer: the stage to draw on, the picture's theme, and a way to put a picture up. */
export interface RoadmapHost {
  readonly stage: HTMLElement;
  theme(): 'light' | 'dark' | 'print' | 'colorblind';
  /** Puts the picture up for the view; `keep` holds the camera where the reader left it. */
  put(view: BundleView, picture: BundlePicture, keep: boolean): void;
  /** The view on the stage now. */
  current(): BundleView | undefined;
  /** Says why there is no picture, on the empty stage; undefined clears it. */
  notice(text: string | undefined): void;
}

export class RoadmapStage {
  private view: BundleView | undefined;
  private data: RoadmapData | undefined;
  private readonly open = new Set<string>();
  private ticket = 0;

  private client: HubClient | undefined;

  constructor(private readonly host: RoadmapHost) {}

  /** A reader signed in to the hub: the roadmap reads its items as them. */
  connect(client: HubClient): void {
    this.client = client;
    if (this.view) void this.load(true);
  }

  /** The prefixes the bundle's roadmaps draw, for the live stream to watch. */
  static kinds(views: readonly BundleView[]): string[] {
    return [...new Set(views.flatMap((v) => (v.roadmap ? [v.roadmap.of] : [])))];
  }

  private lookKey(view: BundleView): string {
    return `vantage.roadmap.look.${location.pathname}#${view.id}`;
  }

  private look(view: BundleView): RoadmapLook {
    const kept = recall(this.lookKey(view));
    return LOOKS.find((l) => l.id === kept)?.id ?? view.roadmap?.look ?? 'lanes';
  }

  /** Shows a roadmap view: what it last drew at once, then its items as they stand. */
  show(view: BundleView): void {
    const same = this.view?.id === view.id;
    this.view = view;
    if (!same) {
      this.data = undefined;
      this.open.clear();
    }
    if (this.data) this.draw(true);
    void this.load(!same);
  }

  /** The live stream says the kind's items moved: read them again, keep the camera. */
  refresh(): void {
    if (this.view && this.host.current()?.id === this.view.id) void this.load(false);
  }

  private async load(first: boolean): Promise<void> {
    const view = this.view;
    const r = view?.roadmap;
    if (!view || !r) return;
    if (!this.client) return this.say('A roadmap draws its items for a reader signed in to the hub.');
    const ticket = ++this.ticket;
    try {
      const data = await this.client.roadmap(r.of, r.toward);
      if (ticket !== this.ticket || this.view !== view) return;
      this.data = data;
      this.draw(!first);
    } catch (err) {
      if (ticket === this.ticket) this.say(err instanceof HubError && err.status === 404 ? `There is no kind ${r.of} you may read.` : 'The items could not be read. The picture draws when the hub answers.');
    }
  }

  private draw(keep: boolean): void {
    const view = this.view;
    if (!view || !this.data || this.host.current()?.id !== view.id) return;
    const look = this.look(view);
    this.host.notice(undefined);
    this.host.put(view, roadmapPicture(this.data, { look, open: this.open }, this.host.theme()), keep);
    this.wire(look);
  }

  /** Cards and shelves open in place; the switch flips the look and keeps it for this reader. */
  private wire(look: RoadmapLook): void {
    const stage = this.host.stage;
    for (const el of stage.querySelectorAll<SVGGElement>('svg .v-rm-card, svg .v-rm-shelf')) {
      const id = el.dataset['id'];
      if (!id) continue;
      const flip = (): void => {
        if (this.open.has(id)) this.open.delete(id);
        else this.open.add(id);
        this.draw(true);
      };
      el.addEventListener('click', (e) => {
        if ((e.target as Element).closest('a')) return;
        e.stopPropagation();
        flip();
      });
      activateOnKey(el, flip);
    }
    const area = stage.parentElement?.parentElement ?? stage;
    area.querySelector(':scope > .v-rm-switch')?.remove();
    const sw = h('div', 'v-rm-switch');
    sw.setAttribute('role', 'group');
    sw.setAttribute('aria-label', 'Show the roadmap as');
    for (const l of LOOKS) {
      const b = button(l.text, () => {
        if (this.view) remember(this.lookKey(this.view), l.id);
        this.draw(false);
      }, `Show as ${l.text.toLowerCase()}`, '');
      b.setAttribute('aria-pressed', String(l.id === look));
      sw.appendChild(b);
    }
    area.appendChild(sw);
  }

  /** Leaves the stage: the switch goes with the view. */
  leave(): void {
    (this.host.stage.parentElement?.parentElement ?? this.host.stage).querySelector(':scope > .v-rm-switch')?.remove();
  }

  private say(text: string): void {
    this.data = undefined;
    this.host.notice(text);
  }
}
