import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): a step only a person can settle. */
export default {
  description: "The hub's own question: a step only a person can settle.",
  what: 'card',
  text: (w) => hubLineCard(w, 'person-line'),
} satisfies ColdCase;
