/** The shop's hub, where no record yet says how hard a job may call the Shop API. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { shop } from '../worlds/shop.ts';

export default {
  async seed(hub, ada) {
    await shop(hub, ada);
  },
} satisfies Seed;
