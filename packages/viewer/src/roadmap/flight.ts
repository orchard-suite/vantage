/**
 * What is in flight, first on the board (VAN-3164): each stream, its
 * outcome or work under no outcome, and its started items with who holds
 * each or that nobody does (VAN-3165).
 */
import type { FlightStream } from '@vantage/layout/core';
import { h } from '../dom.ts';

export function renderFlight(streams: readonly FlightStream[], item: (key: string) => void): HTMLElement {
  const el = h('section', 'rm-flight');
  const total = streams.reduce((n, s) => n + s.items.length, 0);
  el.appendChild(h('h3', undefined, total ? `In flight, ${total}` : 'In flight: nothing started'));
  for (const s of streams) {
    const row = el.appendChild(h('div', 'rm-flight-stream'));
    row.appendChild(h('span', 'rm-flight-name', s.stream ? s.stream.title : 'Work under no outcome'));
    for (const x of s.items) {
      const one = row.appendChild(h('button', 'rm-flight-item'));
      one.type = 'button';
      one.append(h('span', 'rm-key', x.key), h('span', undefined, x.title), h('span', `rm-pill${x.holder ? ' rm-t-in-progress' : ''}`, x.holder ? x.holder : 'nobody holds it'));
      one.title = `${x.key} ${x.title}: ${x.stateText}`;
      one.addEventListener('click', () => item(x.key));
    }
  }
  return el;
}
