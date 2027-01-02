import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): whether work put off to today may start when its check could not be done. */
export default {
  description: "The hub's own question: whether work put off to today may start though its check could not be done.",
  what: 'card',
  text: (w) => hubLineCard(w, 'unchecked'),
} satisfies ColdCase;
