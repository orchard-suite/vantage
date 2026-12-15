import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): whether to try again a goal whose run stopped twice. */
export default {
  description: "The hub's own question: whether to try again a goal whose run stopped twice.",
  what: 'card',
  text: (w) => hubLineCard(w, 'stopped-goal'),
} satisfies ColdCase;
