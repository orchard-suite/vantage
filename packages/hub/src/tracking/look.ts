/**
 * How an item looks where it stands, on its page and in its ring: one
 * rule every surface reads, so a list, a board, and the page agree. A
 * state's class says where it is; the look adds what the class alone
 * hides. Work under way is building while someone is on it and at rest
 * while nobody is. A done item is certified when proof or a second
 * person made it done, and unproven while it stands on someone's word
 * (VAN-3079). Not started and parked items look as their class.
 */
import type { ItemState } from './state.ts';
import type { Grade } from './grade.ts';

export type Look = 'planned' | 'building' | 'resting' | 'unproven' | 'certified' | 'dropped';

export function lookOf(x: { readonly class: ItemState['class']; readonly grade?: Grade | null | undefined; /** Someone holds it, or a live run works it. */ readonly live: boolean }): Look {
  if (x.class === 'in-progress') return x.live ? 'building' : 'resting';
  if (x.class === 'done') return x.grade === 'attested' ? 'unproven' : 'certified';
  return x.class === 'parked' ? 'dropped' : 'planned';
}
