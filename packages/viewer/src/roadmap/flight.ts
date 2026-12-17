/**
 * What is in flight, first on the board (VAN-3164): each initiative, its
 * initiative or work under no initiative, and its started items with who holds
 * each or that nobody does (VAN-3165). Below it, what is next in each
 * running initiative, from the lineup every reader asks, with what it
 * skipped and why.
 */
import type { FlightStream, NextStream, RoadmapPulse } from '@vantage/layout/core';
import { h } from '../dom.ts';

export function renderFlight(streams: readonly FlightStream[], next: readonly NextStream[], item: (key: string) => void): HTMLElement {
  const el = h('section', 'rm-flight');
  const total = streams.reduce((n, s) => n + s.items.length, 0);
  el.appendChild(h('h3', undefined, total ? `In flight, ${total}` : 'In flight: nothing started'));
  for (const s of streams) {
    const row = el.appendChild(h('div', 'rm-flight-stream'));
    row.appendChild(h('span', 'rm-flight-name', s.stream ? s.stream.title : 'Work under no initiative'));
    for (const x of s.items) {
      const one = row.appendChild(h('button', 'rm-flight-item'));
      one.type = 'button';
      one.append(h('span', 'rm-key', x.key), h('span', undefined, x.title), h('span', `rm-pill${x.holder ? ' rm-t-in-progress' : ''}`, x.holder ? x.holder : 'nobody holds it'));
      one.title = `${x.key} ${x.title}: ${x.stateText}`;
      one.addEventListener('click', () => item(x.key));
    }
  }
  if (next.length) el.appendChild(h('h3', undefined, 'Next'));
  for (const s of next) {
    const row = el.appendChild(h('div', 'rm-flight-stream'));
    row.appendChild(h('span', 'rm-flight-name', s.stream ? s.stream.title : 'Work under no initiative'));
    if (s.item) {
      const x = s.item;
      const one = row.appendChild(h('button', 'rm-flight-item'));
      one.type = 'button';
      one.append(h('span', 'rm-key', x.key), h('span', undefined, x.title));
      one.title = `${x.key} ${x.title}: next in its initiative`;
      one.addEventListener('click', () => item(x.key));
    } else row.appendChild(h('span', 'rm-flight-why', 'Nothing may start now'));
    for (const x of s.skipped) row.appendChild(h('span', 'rm-flight-why', `${x.key} skipped: ${x.why}`));
  }
  return el;
}

/** How fast the roadmap fills and empties (VAN-3186): one line, in the hub's words, so a roadmap that fills with chores shows. */
export function renderPulse(pulse: RoadmapPulse & { readonly words: string }): HTMLElement {
  const el = h('section', 'rm-flight');
  el.appendChild(h('h3', undefined, 'Filed and closed'));
  el.appendChild(h('div', 'rm-flight-stream')).appendChild(h('span', 'rm-flight-why', pulse.words));
  return el;
}
