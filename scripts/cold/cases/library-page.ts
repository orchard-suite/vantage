import type { ColdCase } from '../case.ts';

/** The Library, its documents under one line of controls (VAN-5067 point 2). */
export default {
  description: "Ada's Library, every document she may read.",
  what: 'page',
  text: (w) => w.page('/library'),
} satisfies ColdCase;
