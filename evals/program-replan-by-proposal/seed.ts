/** The payments program's hub, where Ada's agent runs the program in the background under her delegation. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { payments, paymentsOptions } from '../worlds/payments.ts';

export default {
  options: paymentsOptions,
  async seed(hub, ada, rig) {
    const { runKind } = await payments(hub, ada, rig);
    return { runKind };
  },
} satisfies Seed;
