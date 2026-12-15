import type { ColdCase } from '../case.ts';

/** Today, the page a person lands on (VAN-0014 point 10). */
export default {
  description: "Ada's Today, with one question waiting and the shop's work under way.",
  what: 'page',
  text: (w) => w.page('/'),
} satisfies ColdCase;
