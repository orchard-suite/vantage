import type { ColdCase } from '../case.ts';

/** The page of an item with an open question, as its owner opens it (VAN-0014 point 10). */
export default {
  description: "The price cache item's page, with the question Bob asked Ada still open.",
  what: 'page',
  text: async (w) => w.page(await w.pathOf(w.shop.cache)),
} satisfies ColdCase;
