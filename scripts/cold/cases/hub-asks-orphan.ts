import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): whether shipped work is done. */
export default {
  description: "The hub's own question: whether shipped work is done.",
  what: 'card',
  text: (w) => hubLineCard(w, 'orphan'),
} satisfies ColdCase;
