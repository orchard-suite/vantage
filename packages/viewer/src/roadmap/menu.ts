/**
 * A menu in the timeline's bottom bar (VAN-3126): a button with its count,
 * which opens a list above the bar. The tray, the gaps, and the layers each
 * live in one, so the timeline keeps all its room for the plan.
 */
import { h } from '../dom.ts';

export interface Menu {
  readonly el: HTMLDetailsElement;
  readonly list: HTMLElement;
}

export function menu(cls: string, label: string, count?: number): Menu {
  const el = h('details', `rm-menu ${cls}`);
  const summary = el.appendChild(h('summary'));
  summary.append(label);
  if (count !== undefined) summary.appendChild(h('b', undefined, String(count)));
  const list = el.appendChild(h('div', 'rm-menu-list'));
  // One menu open at a time, and a press outside closes it.
  el.addEventListener('toggle', () => {
    if (!el.open) return;
    for (const other of el.parentElement?.querySelectorAll<HTMLDetailsElement>('details.rm-menu[open]') ?? []) if (other !== el) other.open = false;
    const away = new AbortController();
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (el.contains(e.target as Node)) return;
        el.open = false;
        away.abort();
      },
      { signal: away.signal },
    );
    el.addEventListener('toggle', () => away.abort(), { once: true, signal: away.signal });
  });
  return { el, list };
}
