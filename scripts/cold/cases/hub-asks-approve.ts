import type { ColdCase } from '../case.ts';
import { hubLineCard } from '../world.ts';

/** One of the hub's own question lines (VAN-0014 point 4): whether an approver a request's type names approves the request. */
export default {
  description: "The hub's own question: whether an approver approves a request.",
  what: 'card',
  text: (w) => hubLineCard(w, 'approve'),
} satisfies ColdCase;
