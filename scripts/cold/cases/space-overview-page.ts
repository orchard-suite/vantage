import type { ColdCase } from '../case.ts';

/** A space's Overview, its dashboard's controls on the space's title line (VAN-5067 point 1). */
export default {
  description: "The shop's Overview, as Ada, its owner, opens it.",
  what: 'page',
  text: (w) => w.page('/w/shop'),
} satisfies ColdCase;
