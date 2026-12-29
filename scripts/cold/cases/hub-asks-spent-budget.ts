import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): whether work that spent what its person gave it goes on. */
export default {
  description: "The hub's own question: whether work that spent all its person let it spend goes on.",
  what: 'card',
  text: (w) => hubLineCard(w, 'spent-budget'),
} satisfies ColdCase;
