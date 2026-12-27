import type { ColdCase } from '../case.ts';

/** Orchestrate's Work tab, what Ada holds by when it comes (VAN-5044 point 4). */
export default {
  description: "Orchestrate's Work tab for Ada, with the work she owns in the shop.",
  what: 'page',
  text: (w) => w.page('/orchestrate?tab=work'),
} satisfies ColdCase;
