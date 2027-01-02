import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): whether a resolved request is solved for whoever asked. */
export default {
  description: "The hub's own question: whether a resolved request solved it.",
  what: 'card',
  text: (w) => hubLineCard(w, 'solved'),
} satisfies ColdCase;
