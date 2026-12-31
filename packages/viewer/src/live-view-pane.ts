/**
 * A view the hub fills for its reader, a roadmap (VAN-3036) or a goal tree
 * (VAN-5054), stands in a pane of its own over the area the canvas takes:
 * the canvas, its zoom bar, and the view card step aside while it shows.
 * Each view keeps its surface, so going back to one keeps its look, its
 * scroll, and its open shelves. A roadmap on show also hears its reader's
 * own stream and reads again each minute, for its builders (VAN-3166), and
 * keeps the level its reader picked in the document's link (VAN-3051).
 */
import { ofKind, type BundleHub, type BundleView } from './bundle.ts';
import { h } from './dom.ts';
import { GoalsSurface } from './goals-surface.ts';
import { keepLive } from './roadmap/live.ts';
import { formatRoute, parseRoute } from './router.ts';
import { hubSource } from './roadmap/source.ts';
import { RoadmapSurface } from './roadmap/surface.ts';

type Surface = RoadmapSurface | GoalsSurface;

/** Puts a view's level in the document's link, in place. */
function keepLevel(view: string, level: string | undefined): void {
  history.replaceState(history.state, '', formatRoute({ view, ...(level ? { level } : {}) }));
}

export class LiveViewPane {
  readonly el: HTMLElement;
  private readonly surfaces = new Map<string, Surface>();
  private current: Surface | undefined;
  /** Stops the live reads of the roadmap on show. */
  private still: (() => void) | undefined;

  constructor(
    private readonly root: HTMLElement,
    private readonly hub: BundleHub | undefined,
  ) {
    this.el = h('div', 'v-rm-pane');
    this.el.hidden = true;
  }

  /** What the live stream watches for the bundle, as its query: the kinds its roadmaps draw, and the codes its whiteboards' items are keyed under. */
  static watched(views: readonly BundleView[], hub: BundleHub | undefined): { kinds?: string; codes?: string } {
    const kinds = new Set(views.flatMap((v) => (v.roadmap ? [ofKind(v.roadmap.of, hub)] : [])).filter(Boolean));
    const codes = new Set(views.flatMap((v) => (v.board?.marks ?? []).flatMap((m) => /^([A-Z][A-Z0-9]*)-[0-9]+$/.exec(m.item ?? m.embed ?? '')?.[1] ?? [])));
    return { ...(kinds.size ? { kinds: [...kinds].join(',') } : {}), ...(codes.size ? { codes: [...codes].join(',') } : {}) };
  }

  /** Shows the view when the hub fills it; any other view gives the area back to the canvas. */
  show(view: BundleView): void {
    if (!view.roadmap && !view.goals) return this.leave();
    this.root.classList.add('v-roadmap');
    this.el.hidden = false;
    if (!this.hub) {
      this.current = undefined;
      this.still?.();
      this.still = undefined;
      this.el.replaceChildren(h('p', 'v-rm-guest', view.roadmap ? 'A roadmap draws its items for a reader signed in to the hub.' : 'A goal tree draws its goals for a reader signed in to the hub.'));
      return;
    }
    let s = this.surfaces.get(view.id);
    const level = parseRoute(location.hash).level;
    if (s instanceof RoadmapSurface && s !== this.current) {
      // Back on a view whose level the reader picked: the link says it again, or the link's own level wins.
      if (level) s.at(level);
      else if (s.levelAt) keepLevel(view.id, s.levelAt);
    }
    if (!s) {
      s = this.surface(view, this.hub);
      this.surfaces.set(view.id, s);
    }
    if (this.current !== s) {
      this.still?.();
      this.still = s instanceof RoadmapSurface ? keepLive(s, { person: true }) : undefined;
    }
    this.current = s;
    // The surface on show stays put: taken out and put back, it would lose the reader's scroll.
    if (this.el.firstElementChild !== s.el || this.el.childElementCount !== 1) this.el.replaceChildren(s.el);
    void s.load();
  }

  private surface(view: BundleView, hub: BundleHub): Surface {
    const r = view.roadmap;
    const level = parseRoute(location.hash).level;
    if (!r) return new GoalsSurface(hub.apiBase, view.title, view.goals ?? {});
    return new RoadmapSurface(hubSource(hub.apiBase, ofKind(r.of, hub), { ...(r.toward ? { toward: r.toward } : {}), ...(r.query ? { query: r.query } : {}) }, hub.csrf), { title: view.title, onLevel: (id) => keepLevel(view.id, id), ...(level ? { level } : {}), ...(r.lanes ? { lanes: r.lanes } : {}), look: r.look === 'lanes' ? 'schedule' : r.look, ...(r.look === 'path' && r.toward ? { outcome: r.toward } : {}) });
  }

  /** The reader's own move in the link: the roadmap on show goes to the level it names. */
  follow(level: string | undefined): void {
    if (this.current instanceof RoadmapSurface) this.current.at(level);
  }

  leave(): void {
    this.root.classList.remove('v-roadmap');
    this.el.hidden = true;
    this.current = undefined;
    this.still?.();
    this.still = undefined;
  }

  /** The live stream says items moved: the view on show reads them again. */
  refresh(): void {
    void this.current?.load();
  }
}
