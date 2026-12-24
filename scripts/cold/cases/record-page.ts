import type { ColdCase } from '../case.ts';

/** A decision record's page, its decision in the first screen (VAN-5067 point 2). */
export default {
  description: "The shop's record that orders live in Postgres, as Ada opens it.",
  what: 'page',
  text: async (w) => {
    const key = /\bSHOP-\d+\b/.exec(await w.ada.call('vantage_find', { query: 'Orders live in Postgres', in: 'SHOP' }))?.[0];
    if (!key) throw new Error('the shop holds no record that orders live in Postgres');
    return w.page(await w.pathOf(key));
  },
} satisfies ColdCase;
