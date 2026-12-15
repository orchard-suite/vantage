import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): who should own an item no rule gives an owner. */
export default {
  description: "The hub's own question: who should own an item no rule gives an owner.",
  what: 'card',
  text: (w) => hubLineCard(w, 'owner'),
} satisfies ColdCase;
