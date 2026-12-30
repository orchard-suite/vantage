import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): whether to drop work whose every part was dropped. */
export default {
  description: "The hub's own question: whether to drop open work whose every part was dropped.",
  what: 'card',
  text: (w) => hubLineCard(w, 'dropped-parts'),
} satisfies ColdCase;
