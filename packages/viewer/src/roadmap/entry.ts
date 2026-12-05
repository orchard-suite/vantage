/**
 * The roadmap bundle (VAN-3036): it mounts the roadmap surface on an
 * element, reads the kind's items through the page's own session, narrowed
 * by the tab's filters, and keeps them live from the kind's document
 * stream. Picking a look keeps it in the page's address, so a link opens on
 * it. The app mounts it with `vantageRoadmap.mount`, which hands back the
 * teardown; a page the hub draws marks its mount with `data-kind`, and the
 * bundle mounts those on load.
 */
import type { RoadmapLook } from '@vantage/model';
import { hubSource } from './source.ts';
import { LOOKS, RoadmapSurface } from './surface.ts';

/** What a mount is of: the kind, the look it opens on, the filters, and the live stream. */
export interface RoadmapMountOptions {
  readonly kind: string;
  readonly title?: string;
  readonly look: string;
  readonly query: Readonly<Record<string, string>>;
  readonly memory: string;
  readonly events?: string;
  readonly pick: boolean;
  readonly fixed: boolean;
  /** The session's CSRF token, for a write the surface makes; else the page's meta tag. */
  readonly csrf?: string;
}

/** The bundle's one entry, on `window.vantageRoadmap`. */
export interface RoadmapBundle {
  /** Mounts the surface on the element; the answer takes it down again. */
  readonly mount: (el: HTMLElement, o: RoadmapMountOptions) => () => void;
}

function mount(el: HTMLElement, o: RoadmapMountOptions): () => void {
  const look: RoadmapLook = LOOKS.find((l) => l.id === o.look)?.id ?? 'lanes';
  const csrf = o.csrf ?? document.querySelector<HTMLMetaElement>('meta[name=csrf]')?.content;
  const surface = new RoadmapSurface(hubSource('/api/v1', o.kind, { ...o.query }, csrf), {
    ...(o.title ? { title: o.title } : {}),
    look,
    memory: o.memory,
    pick: o.pick,
    fixed: o.fixed,
    onLook: (l) => {
      const u = new URL(location.href);
      u.searchParams.set('look', l);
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
    look: d['look'] ?? 'lanes',
    query: JSON.parse(d['query'] ?? '{}') as Record<string, string>,
    memory: d['memory'] ?? `vantage.roadmap.look.work.${d['kind']}`,
    ...(d['events'] ? { events: d['events'] } : {}),
    pick: d['pick'] === '1',
    fixed: d['fixed'] === '1',
  });
}

(window as unknown as { vantageRoadmap: RoadmapBundle }).vantageRoadmap = { mount };
for (const el of document.querySelectorAll<HTMLElement>('.rm-mount[data-kind]')) mountMarked(el);
