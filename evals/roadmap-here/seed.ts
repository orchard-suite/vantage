/**
 * The shop's floor, where the checkout page waits on the price cache, and
 * the receipt waits on the saved card goal, which nobody has finished.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { act, floor, floorOptions } from '../worlds/floor.ts';

export default {
  options: floorOptions,
  async seed(hub, ada) {
    const f = await floor(hub, ada);
    await act(ada, { item: f.shown, link: { rel: 'waits-on', target: f.cache } });
    if (f.shown !== 'SHOPW-6' || f.cache !== 'SHOPW-5' || f.receipt !== 'SHOPW-3' || f.card !== 'SHOPW-2') throw new Error('the roadmap-here case names SHOPW-2, 3, 5, and 6, and the hub filed others');
  },
} satisfies Seed;
