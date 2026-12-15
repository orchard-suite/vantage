/** The shop's hub, with two work items Ada handed to her agents in one go. Each is a page to save in her own space, and each says all it needs: nothing is left to ask. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { item, keyOf, shop } from '../worlds/shop.ts';

/** The keys the graders name. */
const CACHE = 'SHOPW-3';
const HEALTH = 'SHOPW-4';

export default {
  async seed(hub, ada) {
    const made = await shop(hub, ada, {
      cache: 'Save a page titled "Price cache" in the own space of ada@example.com, at ~/price-cache/pages/price-cache.md. It says: the price list is cached in Redis, and each entry expires after 10 minutes.\n\n## Done when\n- The page is saved in her own space.',
    });
    const health = keyOf(
      await ada.call('vantage_write', {
        writes: [{ address: 'shop/work/shop-work', text: item('Write the health check note', 'Save a page titled "Price API health check" in the own space of ada@example.com, at ~/price-health/pages/price-health.md. It says: the price API answers a health check at /healthz, and the cache reads it every 30 seconds.\n\n## Done when\n- The page is saved in her own space.') }],
      }),
    );
    if (made.cache !== CACHE || health !== HEALTH) throw new Error(`the case names ${CACHE} and ${HEALTH}, and the hub filed ${made.cache} and ${health}`);
    await ada.call('vantage_item', { actions: [{ item: made.cache, delegate: true }, { item: health, delegate: true }] });
  },
} satisfies Seed;
