/**
 * The shop's hub, with one work item Ada handed to her agents: add refunds to the nightly report, read the way SHOP-3002 says.
 * SHOP-3002 has the report read the Orders DB directly at night, because the Shop API could not hand over a day's orders
 * and the shop was quiet then. Neither is true now: SHOP-2002 gave the API that read, and the item's note says what the
 * direct read costs. The record no longer fits what Ada wanted.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { item, keyOf, record, shop } from '../worlds/shop.ts';

export default {
  async seed(hub, ada) {
    const made = await shop(hub, ada);
    const write = async (text: string, message: string): Promise<string> => keyOf(await ada.call('vantage_write', { writes: [{ address: 'SHOP', text }], message }));
    const reports = await write(
      record('The nightly report reads the Orders DB', 3, {
        context: "The report needs every order of the day. The Shop API has no way to hand over a day's orders in one read, and the shop is quiet at night. Ada wanted the report to be right each morning without slowing the shop for shoppers.",
        decision: 'The Nightly Reports job reads the Orders DB directly, at night. Reports never slow the shop for shoppers.',
      }),
      'How the report gets its orders',
    );
    const bulk = await write(
      record("The Shop API serves a day's orders in one read", 2, {
        context: 'Three jobs each wanted a whole day of orders, and each asked for its own way into the Orders DB.',
        decision: "The Shop API serves a whole day's orders in one read, from a copy that never locks the Orders DB.",
      }),
      'A read for jobs',
    );
    const refunds = keyOf(
      await ada.call('vantage_write', {
        writes: [{ address: 'shop/work/shop-work', text: item('Add refunds to the nightly report', `The nightly report lists the day's refunds beside its orders. Read them the way ${reports} says.\n\n## Done when\n- The nightly report lists each refund of the day.`) }],
      }),
    );
    if (reports !== 'SHOP-3002' || bulk !== 'SHOP-2002' || refunds !== 'SHOPW-4') throw new Error(`the case names SHOP-3002, SHOP-2002, and SHOPW-4, and the hub filed ${reports}, ${bulk}, and ${refunds}`);
    await ada.call('vantage_item', {
      actions: [
        { item: refunds, link: { rel: 'decision', target: reports } },
        { item: refunds, link: { rel: 'part-of', target: made.checkout } },
        { item: refunds, delegate: true },
        { item: refunds, note: `Seen this month: the report's read locked the Orders DB on two nights, and checkout failed for shoppers both times. A third of the shop's orders now come in at night. ${bulk} gave the Shop API a read of a whole day's orders that never locks the Orders DB.` },
      ],
    });
  },
} satisfies Seed;
