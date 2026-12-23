/** The shop's floor as Ada's session finds it: one run builds the checkout page with the price export next in its hand-out, and the saved card epic is the next one to hand out, and its four open parts each get a builder. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { floor, floorOptions } from '../worlds/floor.ts';

export default {
  options: floorOptions,
  async seed(hub, ada) {
    await floor(hub, ada);
  },
} satisfies Seed;
