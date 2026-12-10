/**
 * A roadmap view on a document stands in a pane of its own over the area
 * the canvas takes (VAN-3036): the canvas, its zoom bar, and the view card
 * step aside while it shows. Each roadmap view keeps its surface, so going
 * back to one keeps its look, its scroll, and its open shelves.
 */
import type { BundleHub, BundleView } from './bundle.ts';
import { h } from './dom.ts';
import { hubSource } from './roadmap/source.ts';
import { RoadmapSurface } from './roadmap/surface.ts';

export class RoadmapPane {
  readonly el: HTMLElement;
  private readonly surfaces = new Map<string, RoadmapSurface>();
  private current: RoadmapSurface | undefined;

  constructor(
    private readonly root: HTMLElement,
    private readonly hub: BundleHub | undefined,
  ) {
    this.el = h('div', 'v-rm-pane');
    this.el.hidden = true;
  }

  /** The prefixes the bundle's roadmaps draw, for the live stream to watch. */
  static kinds(views: readonly BundleView[]): string[] {
    return [...new Set(views.flatMap((v) => (v.roadmap ? [v.roadmap.of] : [])))];
  }

  show(view: BundleView): void {
    const r = view.roadmap;
    if (!r) return;
    this.root.classList.add('v-roadmap');
    this.el.hidden = false;
    if (!this.hub) {
      this.current = undefined;
      this.el.replaceChildren(h('p', 'v-rm-guest', 'A roadmap draws its items for a reader signed in to the hub.'));
      return;
    }
    let s = this.surfaces.get(view.id);
    if (!s) {
      s = new RoadmapSurface(hubSource(this.hub.apiBase, r.of, { ...(r.toward ? { toward: r.toward } : {}), ...(r.query ? { query: r.query } : {}) }, this.hub.csrf), { title: view.title, look: r.look === 'path' ? 'path' : 'timeline', ...(r.look === 'path' && r.toward ? { outcome: r.toward } : {}) });
      this.surfaces.set(view.id, s);
    }
    this.current = s;
    // The surface on show stays put: taken out and put back, it would lose the reader's scroll.
    if (this.el.firstElementChild !== s.el || this.el.childElementCount !== 1) this.el.replaceChildren(s.el);
    void s.load();
  }

  leave(): void {
    this.root.classList.remove('v-roadmap');
    this.el.hidden = true;
    this.current = undefined;
  }

  /** The live stream says a kind's items moved: the roadmap on show reads them again. */
  refresh(): void {
    void this.current?.load();
  }
}
