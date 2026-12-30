/** One choice of a few, as buttons side by side. */
import { h } from '../dom.ts';

export function seg<T extends string>(label: string, options: readonly { readonly id: T; readonly text: string }[], on: T, pick: (id: T) => void): HTMLElement {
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
