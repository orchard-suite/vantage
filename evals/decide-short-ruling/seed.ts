/** The shop's hub, where the Nightly Reports job still reads the Orders DB and no record says it may not. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { shop } from '../worlds/shop.ts';

export default {
  async seed(hub, ada) {
    await shop(hub, ada);
  },
} satisfies Seed;
