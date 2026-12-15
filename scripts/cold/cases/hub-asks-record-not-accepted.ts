import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): a decision record the item waited on that was not accepted. */
export default {
  description: "The hub's own question: a decision record the item waited on that was not accepted.",
  what: 'card',
  text: (w) => hubLineCard(w, 'record-not-accepted'),
} satisfies ColdCase;
