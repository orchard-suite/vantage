/** The shop's hub, whose roadmap holds an outcome about orders reaching the carrier, with no work under it yet. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { item, shop } from '../worlds/shop.ts';

export default {
  async seed(hub, ada) {
    await shop(hub, ada);
    await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-roadmap', text: item('Every paid order reaches the carrier', 'A paid order is handed to the carrier, even when something on the way fails.', { priority: 'high' }) }] });
  },
} satisfies Seed;
