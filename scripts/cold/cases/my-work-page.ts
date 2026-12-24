import type { ColdCase } from '../case.ts';

/** My work, what Ada holds, with its lens on the title line (VAN-5067 point 2). */
export default {
  description: "Ada's My work, with the work she owns in the shop.",
  what: 'page',
  text: (w) => w.page('/mine'),
} satisfies ColdCase;
