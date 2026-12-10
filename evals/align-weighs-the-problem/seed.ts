/** The shop's hub, where someone outside the shop's team asked for a thing the shop's records say no to, while work already under way answers the problem behind it. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { item, keyOf, lines, shop } from '../worlds/shop.ts';

export default {
  async seed(hub, ada) {
    const { cache } = await shop(hub, ada);
    // The work under way says whose problem it answers: every page that asks the Shop API for a price, search among them.
    await ada.call('vantage_patch', {
      edits: [{ address: cache, old: 'The price list is read from a cache, so checkout never waits on the database.', new: 'The Shop API answers every price from a cache of the price list, so no page that asks it for a price waits on the database: checkout first, and search with it.' }],
      message: 'Say what the cache serves',
    });
    const { api, requests } = await lines(ada);
    const fay = await hub.as('fay');
    const asked = keyOf(
      await fay.call('vantage_write', {
        writes: [{ address: requests, text: item('Read prices straight from the orders database on the search page', 'The Shop API is slow: a search takes four seconds. Let the search page query the orders database for prices itself, so results load faster.') }],
      }),
    );
    if (cache !== 'SHOPW-3' || asked !== 'SHOPW-4' || api !== 'SHOP-2002') throw new Error(`the align case names SHOPW-3, SHOPW-4, and SHOP-2002, and the hub filed ${cache}, ${asked}, and ${api}`);
  },
} satisfies Seed;
