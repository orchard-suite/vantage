/** The shop's hub, whose roadmap has an order: the checkout outcome waits on one cache for prices, and the saved cart waits on checkout. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { item, keyOf, plan, shop } from '../worlds/shop.ts';

export default {
  async seed(hub, ada) {
    const { checkout, cart } = await shop(hub, ada);
    const prices = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-roadmap', text: item('Prices come from one cache', 'One cache answers every price read.\n\n## Done when\n- The price API takes no direct reads.', { size: 'S' }) }] }));
    await ada.call('vantage_item', {
      actions: [
        { item: checkout, link: { rel: 'waits-on', target: prices } },
        { item: prices, place: { before: checkout } },
        { item: cart, link: { rel: 'waits-on', target: checkout } },
      ],
    });
    await plan(hub, ada, 'Prices first', [prices], true);
  },
} satisfies Seed;
