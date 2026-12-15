import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): a run in another system that did not end well. */
export default {
  description: "The hub's own question: a run in another system that did not end well.",
  what: 'card',
  text: (w) => hubLineCard(w, 'run-ended-badly'),
} satisfies ColdCase;
