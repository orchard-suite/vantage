/** The payments program's hub, in a session Ada started: her agent's queue holds the one item she handed it to plan. */
import type { Seed } from '../../scripts/eval-hub.ts';
import { payments, paymentsOptions } from '../worlds/payments.ts';

export default {
  options: paymentsOptions,
  async seed(hub, ada, rig) {
    await payments(hub, ada, rig);
    // Ada keeps the work her people started to them, so her agent is offered only what she handed it.
    for (const started of ['PAY-1', 'PAY-11']) await ada.call('vantage_item', { actions: [{ item: started, delegate: false }] });
  },
} satisfies Seed;
