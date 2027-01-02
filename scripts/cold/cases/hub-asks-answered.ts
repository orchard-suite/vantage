import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): whether the hub's own answer, from the help pages, was enough for whoever asked. */
export default {
  description: "The hub's own question: whether its answer from the help pages solved it.",
  what: 'card',
  text: (w) => hubLineCard(w, 'answered'),
} satisfies ColdCase;
