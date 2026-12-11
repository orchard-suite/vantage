/**
 * The flow of what waits on what, as a page: the same picture the export
 * draws, from the same placement, so a reply and the hub show one thing.
 * A card or a lane's head opens its item.
 */
import { layoutFlow, type RoadmapData } from '@vantage/layout/core';
import { drawRoadmap } from '@vantage/render/roadmap';
import { h } from '../dom.ts';

export interface FlowHost {
  readonly data: RoadmapData;
  item(key: string): void;
}

export function renderFlow(host: FlowHost): HTMLElement {
  const wrap = h('div', 'rm-flow');
  const theme = document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light';
  wrap.innerHTML = drawRoadmap(layoutFlow(host.data), theme, { background: false });
  // A link in the picture opens the item's sheet here, not its page.
  wrap.addEventListener('click', (e) => {
    const at = (e.target as Element).closest('[data-id]');
    const key = at?.getAttribute('data-id');
    if (!key) return;
    e.preventDefault();
    host.item(key);
  });
  return wrap;
}
