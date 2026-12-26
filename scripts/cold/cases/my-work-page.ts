import type { ColdCase } from '../case.ts';

/** Orchestrate's List, what Ada holds by when it comes (VAN-5044 point 4). */
export default {
  description: "Orchestrate's List for Ada, with the work she owns in the shop.",
  what: 'page',
  text: (w) => w.page('/orchestrate?look=list'),
} satisfies ColdCase;
