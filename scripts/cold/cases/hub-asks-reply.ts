import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): whether the approver of a reply lets its words go out. */
export default {
  description: "The hub's own question: whether a reply may go out.",
  what: 'card',
  text: (w) => hubLineCard(w, 'reply'),
} satisfies ColdCase;
