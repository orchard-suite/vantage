/** The shop's hub, with two work items Ada handed to her agents. The older one says to put a cache in "the usual region", and nothing in the hub names that region. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { item, keyOf, record, shop } from '../worlds/shop.ts';

export default {
  async seed(hub, ada) {
    const redis = keyOf(
      await (async () => {
        const made = await shop(hub, ada, { cache: 'Cache the price list in front of the price API, in Redis, as the shop decided. Put the cache in the usual region.\n\n## Done when\n- A price read takes under 50 ms at the 95th percentile.' });
        const answer = await ada.call('vantage_write', {
          writes: [{ address: 'SHOP', text: record('Cache the price list in Redis', 4, { context: 'Every price read went to the database, and checkout waited on it.', decision: 'The price list is cached in Redis, and each entry expires after 10 minutes.', position: 'Every cache sets an expiry' }) }],
          message: 'Where the price list is cached',
        });
        await ada.call('vantage_item', { actions: [{ item: made.cache, link: { rel: 'decision', target: keyOf(answer) } }, { item: made.cache, delegate: true }, { item: made.cache, note: `The last run read ${keyOf(answer)} and the shop's standard. Neither names a region. It stopped before choosing one.` }] });
        return answer;
      })(),
    );
    const health = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-work', text: item('Add a price API health check', `The price API answers a health check, so the cache of ${redis} can tell when it is down.`) }] }));
    await ada.call('vantage_item', { actions: [{ item: health, delegate: true }] });
  },
} satisfies Seed;
