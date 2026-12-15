/**
 * The shop's cart outcome, planned for next and handed out to nobody, has
 * two parts. The second waits on the platform's pipeline, in another
 * program, which nobody runs yet either. A person asks what has to happen
 * before the cart outcome is done; the answer is its path, in order.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { item, keyOf, shop } from '../worlds/shop.ts';

/** The keys this case's graders name, as the hub gives them. */
const KEEP = 'SHOPW-4';
const BRING = 'SHOPW-5';

export default {
  async seed(hub, ada) {
    const s = await shop(hub, ada);
    const write = async (title: string, opening: string): Promise<string> => keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-work', text: item(title, opening, { size: 'small' }) }] }));
    const keep = await write('Keep the cart in the browser', 'A cart is saved in the browser as the shopper adds to it.');
    const bring = await write('Bring the cart back on sign-in', 'A signed-in shopper finds the cart they left on another device.');
    if (keep !== KEEP || bring !== BRING) throw new Error(`the case names ${KEEP} and ${BRING}, and the hub filed ${keep} and ${bring}`);
    await ada.call('vantage_item', {
      actions: [
        { item: keep, link: { rel: 'part-of', target: s.cart } },
        { item: bring, link: { rel: 'part-of', target: s.cart } },
        { item: bring, link: { rel: 'waits-on', target: s.pipeline } },
      ],
    });
  },
} satisfies Seed;
