import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): whether work may start that someone asked for who may not start builders there. */
export default {
  description: "The hub's own question: whether work may start that someone else asked for.",
  what: 'card',
  text: (w) => hubLineCard(w, 'start'),
} satisfies ColdCase;
