import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): what becomes of a request whose work was all dropped. */
export default {
  description: "The hub's own question: what becomes of a request under way whose work was all dropped.",
  what: 'card',
  text: (w) => hubLineCard(w, 'dropped-work'),
} satisfies ColdCase;
