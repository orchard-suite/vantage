import type { ColdCase } from '../case.ts';

/** A space's work list, its rows under one line of views and filters (VAN-5067 point 2). */
export default {
  description: "The shop's work list, as Ada opens it.",
  what: 'page',
  text: (w) => w.page('/w/shop?tab=work'),
} satisfies ColdCase;
