/**
 * The timeline's layers (VAN-3126): what it draws over the bars, each one
 * a reader turns on or off. The choice is the reader's own, kept in this
 * browser, so the Map opens as they left it. A layer off hides its marks
 * by a class on the timeline; nothing is drawn again.
 */
import { h } from '../dom.ts';

export const LAYERS = [
  { id: 'waits', text: 'Wait lines' },
  { id: 'milestones', text: 'Milestones' },
  { id: 'agents', text: 'Agents at work' },
  { id: 'yours', text: 'Waits on you' },
  { id: 'done', text: 'Done history' },
  { id: 'gaps', text: 'Gaps' },
] as const;
export type Layer = (typeof LAYERS)[number]['id'];

const KEY = 'vantage.roadmap.layers.off';

/** The layers this reader turned off. */
export function layersOff(): Set<Layer> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return new Set((Array.isArray(raw) ? raw : []).filter((x): x is Layer => LAYERS.some((l) => l.id === x)));
  } catch {
    return new Set();
  }
}

/** Puts each layer's class on the timeline: `no-<layer>` while it is off. */
export function applyLayers(el: HTMLElement, off: ReadonlySet<Layer>): void {
  for (const l of LAYERS) el.classList.toggle(`no-${l.id}`, off.has(l.id));
}

/** The Layers menu: a box per layer, which turns it on or off at once and keeps the choice. */
export function renderLayers(target: HTMLElement): HTMLElement {
  const off = layersOff();
  applyLayers(target, off);
  const menu = h('details', 'rm-layers');
  menu.appendChild(h('summary', undefined, 'Layers'));
  const list = menu.appendChild(h('div', 'rm-layers-list'));
  for (const l of LAYERS) {
    const row = list.appendChild(h('label'));
    const box = row.appendChild(h('input'));
    box.type = 'checkbox';
    box.checked = !off.has(l.id);
    box.addEventListener('change', () => {
      if (box.checked) off.delete(l.id);
      else off.add(l.id);
      applyLayers(target, off);
      try {
        localStorage.setItem(KEY, JSON.stringify([...off]));
      } catch {
        // A browser that keeps nothing still toggles for this page.
      }
    });
    row.append(' ', l.text);
  }
  return menu;
}
