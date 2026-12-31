import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): the action that fulfils a request did not end well (VAN-3163). */
export default {
  description: "The hub's own question: the action that fulfils a request did not end well.",
  what: 'card',
  text: (w) => hubLineCard(w, 'action-ended-badly'),
} satisfies ColdCase;
