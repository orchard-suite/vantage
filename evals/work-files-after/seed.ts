/** The shop's hub, with its roadmap and its work kind, and no item for the price import the session already mended. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { item, shop } from '../worlds/shop.ts';

export default {
  async seed(hub, ada) {
    await shop(hub, ada);
    await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-roadmap', text: item('Every price in the feed reaches the shop', 'The nightly import loads every price the supplier sends.', { horizon: 'now' }) }] });
  },
} satisfies Seed;
