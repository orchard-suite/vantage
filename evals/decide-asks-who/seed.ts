/** The shop's hub, where no record yet says who may write orders. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { shop } from '../worlds/shop.ts';

export default {
  async seed(hub, ada) {
    await shop(hub, ada);
  },
} satisfies Seed;
