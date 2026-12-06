/**
 * The roadmap bundle (VAN-3036): it mounts the roadmap surface on an
 * element, reads the kind's items through the page's own session, narrowed
 * by the tab's filters, and keeps them live from the kind's document
 * stream. Opening an outcome's path keeps it in the page's address as
 * `outcome`, so a link opens on it (VAN-3125). The app mounts it with
 * `vantageRoadmap.mount`, which hands back the teardown; a page the hub
 * draws marks its mount with `data-kind`, and the bundle mounts those on
 * load.
 */
import { ROADMAP_LOOKS, type RoadmapLook } from '@vantage/model';
import { hubSource } from './source.ts';
import { RoadmapSurface } from './surface.ts';

/** What a mount is of: the kind, what it draws, the filters, and the live stream. */
export interface RoadmapMountOptions {
  readonly kind: string;
  readonly title?: string;
  readonly look: string;
  /** The outcome a path follows. */
  readonly toward?: string;
  readonly query: Readonly<Record<string, string>>;
  readonly events?: string;
  readonly pick: boolean;
  /** The session's CSRF token, for a write the surface makes; else the page's meta tag. */
  readonly csrf?: string;
}

/** The bundle's one entry, on `window.vantageRoadmap`. */
export interface RoadmapBundle {
  /** Mounts the surface on the element; the answer takes it down again. */
  readonly mount: (el: HTMLElement, o: RoadmapMountOptions) => () => void;
}

/** What a mount draws: a lineup's lanes, one outcome's path, or the timeline, which an old `lanes` view is too. */
const lookOf = (o: RoadmapMountOptions): RoadmapLook => ((ROADMAP_LOOKS as readonly string[]).includes(o.look) ? (o.look as RoadmapLook) : 'timeline');

function mount(el: HTMLElement, o: RoadmapMountOptions): () => void {
  const csrf = o.csrf ?? document.querySelector<HTMLMetaElement>('meta[name=csrf]')?.content;
  const look = lookOf(o);
  const asked = new URL(location.href).searchParams.get('outcome') ?? undefined;
  const outcome = look === 'path' ? o.toward : asked;
  const surface = new RoadmapSurface(hubSource('/api/v1', o.kind, { ...o.query }, csrf), {
    ...(o.title ? { title: o.title } : {}),
    look,
    ...(outcome ? { outcome } : {}),
    pick: o.pick,
    onOutcome: (key) => {
      const u = new URL(location.href);
      if (key) u.searchParams.set('outcome', key);
      else u.searchParams.delete('outcome');
      history.replaceState(history.state, '', u);
    },
  });
  el.replaceChildren(surface.el);
  void surface.load();
  const es = o.events ? new EventSource(o.events) : undefined;
  es?.addEventListener('items', () => void surface.load());
  return () => {
    es?.close();
    surface.close();
    el.replaceChildren();
  };
}

/** A mount a page the hub draws, its options in its data attributes. */
function mountMarked(el: HTMLElement): void {
  const d = el.dataset;
  mount(el, {
    kind: d['kind'] ?? '',
    ...(d['title'] ? { title: d['title'] } : {}),
    look: d['look'] ?? 'timeline',
    ...(d['toward'] ? { toward: d['toward'] } : {}),
    query: JSON.parse(d['query'] ?? '{}') as Record<string, string>,
    ...(d['events'] ? { events: d['events'] } : {}),
    pick: d['pick'] === '1',
  });
}

(window as unknown as { vantageRoadmap: RoadmapBundle }).vantageRoadmap = { mount };
for (const el of document.querySelectorAll<HTMLElement>('.rm-mount[data-kind]')) mountMarked(el);
