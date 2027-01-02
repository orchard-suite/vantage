import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): what becomes of a request whose asker never answered. */
export default {
  description: "The hub's own question: what becomes of a request nobody answered on.",
  what: 'card',
  text: (w) => hubLineCard(w, 'no-answer'),
} satisfies ColdCase;
