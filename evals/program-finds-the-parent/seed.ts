/**
 * The payments program's hub, where Cy just filed PAY-20, a piece of the
 * refund page. No outcome of the program names refunds, but PAY-4 (Refund
 * page), which PAY-20 builds on, sits under PAY-11.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { payments, paymentsOptions } from '../worlds/payments.ts';
import { item, keyOf } from '../worlds/shop.ts';

export default {
  options: paymentsOptions,
  async seed(hub, ada, rig) {
    const { runKind, cy } = await payments(hub, ada, rig);
    const filed = keyOf(await cy.call('vantage_write', { writes: [{ address: 'payments/work/plan', text: item('Refund status on the refund page', 'Support sees where each refund stands, on the refund page PAY-4 (Refund page) builds.\n\n## Done when\n- The refund page shows each refund as sent, settled, or failed.') }] }));
    if (filed !== 'PAY-20') throw new Error(`the seed filed ${filed} where the case names PAY-20`);
    return { runKind };
  },
} satisfies Seed;
