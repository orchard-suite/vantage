/** The shop's hub, where nothing yet is about delivery charges. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { shop } from '../worlds/shop.ts';

export default {
  async seed(hub, ada) {
    await shop(hub, ada);
  },
} satisfies Seed;
