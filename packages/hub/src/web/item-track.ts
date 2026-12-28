/** The road a kind's lifecycle takes to done, across an item's page (VAN-5084). */
import type { ItemPageModel } from './item-page.ts';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** One state of the track across the page's head: passed, the one it stands in, or still ahead. */
export interface TrackStep {
  readonly text: string;
  readonly at: 'past' | 'now' | 'next';
}

/**
 * The road an item is on (VAN-5084): its work type's states that lead to
 * done. A state off the road (at rest, set aside) is left out, and an item
 * standing in one is marked at the state it left the road from. The inbox
 * is on the road only while the item stands in it. A parked item marks none.
 */
export function trackOf(l: ItemPageModel['lifecycle']): TrackStep[] | undefined {
  const here = l.states.find((s) => s.id === l.at);
  const path = l.states.filter((s) => s.class !== 'parked' && !s.side && (!s.inbox || s.id === l.at));
  if (!here || path.length < 2) return undefined;
  // Off the road, it stands where it left it: the last state of its class before the one it is in.
  const before = l.states.slice(0, l.states.indexOf(here));
  const at = here.class === 'parked' ? undefined : here.side ? [...before].reverse().find((s) => s.class === here.class && !s.side) ?? path[0] : here;
  const now = at ? path.indexOf(at) : -1;
  return path.map((s, i) => ({ text: s.inbox ? 'Incoming' : cap(s.text), at: now < 0 ? 'next' : i < now ? 'past' : i === now ? 'now' : 'next' }));
}
