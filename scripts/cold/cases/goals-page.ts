import type { ColdCase } from '../case.ts';

/** Goals, whose first screen once held four rows of controls before a goal (VAN-5067 point 2). */
export default {
  description: "Ada's Goals page, the goals of the spaces she is in.",
  what: 'page',
  text: (w) => w.page('/goals'),
} satisfies ColdCase;
