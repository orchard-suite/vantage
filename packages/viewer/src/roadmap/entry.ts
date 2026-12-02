/**
 * The roadmap bundle the Work tab loads (VAN-3036): it finds the tab's
 * mount, reads the kind's items through the page's own session, narrowed by
 * the tab's filters, and keeps them live from the kind's document stream.
 * Picking a look keeps it in the page's address, so a link opens on it.
 */
import type { RoadmapLook } from '@vantage/model';
import { hubSource } from './source.ts';
import { LOOKS, RoadmapSurface } from './surface.ts';

function mount(el: HTMLElement): void {
  const d = el.dataset;
  const look: RoadmapLook = LOOKS.find((l) => l.id === d['look'])?.id ?? 'lanes';
  const query = JSON.parse(d['query'] ?? '{}') as Record<string, string>;
  const csrf = document.querySelector<HTMLMetaElement>('meta[name=csrf]')?.content;
  const surface = new RoadmapSurface(hubSource('/api/v1', d['kind'] ?? '', query, csrf), {
    ...(d['title'] ? { title: d['title'] } : {}),
    look,
    memory: d['memory'] ?? `vantage.roadmap.look.work.${d['kind']}`,
    pick: d['pick'] === '1',
    fixed: d['fixed'] === '1',
    onLook: (l) => {
      const u = new URL(location.href);
      u.searchParams.set('look', l);
      history.replaceState(null, '', u);
    },
  });
  el.replaceChildren(surface.el);
  void surface.load();
  if (d['events']) {
    const es = new EventSource(d['events']);
    es.addEventListener('items', () => void surface.load());
  }
}

for (const el of document.querySelectorAll<HTMLElement>('.rm-mount')) mount(el);
