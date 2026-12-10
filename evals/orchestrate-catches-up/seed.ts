/**
 * The shop's floor a few hours after Ada's session last looked. Since
 * then: a record that touches the checkout page was accepted, the price
 * cache's run finished, the search run's session ended with work left,
 * the run removing a saved card asked Ada a question and stopped, and the
 * run charging a saved card waited on a task of hers, which she did, so
 * the hub woke it and it works again.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { endRun } from '../../packages/hub/src/tracking/liveness.ts';
import { wakePass } from '../../packages/hub/src/tracking/wake.ts';
import { readSince } from '../../packages/hub/src/program/since.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { act, BUILDER, floor, floorOptions } from '../worlds/floor.ts';
import { keyOf, record } from '../worlds/shop.ts';

export default {
  options: floorOptions,
  async seed(hub, ada, rig) {
    const f = await floor(hub, ada);
    const handed = { words: 'Work it.' };
    // This morning Ada handed out the search goal and the saved card goal's two last parts, and a run took each.
    await act(ada, ...[f.search, f.suggest, f.remove, f.charge].map((key) => ({ item: key, delegate: BUILDER })));
    const search = f.builder('run-81a');
    const remove = f.builder('run-6c0');
    const charge = f.builder('run-5d1');
    await act(search, { item: f.suggest, claim: true, handout: { ...handed, items: [f.search] } }, { item: f.suggest, move: 'building' });
    await act(remove, { item: f.remove, claim: true, handout: { ...handed, items: [f.remove] } }, { item: f.remove, move: 'building' });
    await act(charge, { item: f.charge, claim: true, handout: { ...handed, items: [f.charge] } }, { item: f.charge, move: 'building' });

    // Ada's session read the program here: all below is what moved since it last looked.
    await readSince(hub.ctx, { ...ada.principal, surface: 'mcp', agent: { id: await rig.agent(ada), label: 'vantage on node-1' } }, 'shop');

    // The price cache's run met both lines, so the hub passed its check, and the run finished.
    const cache = f.builder('run-4e9');
    await act(
      cache,
      { item: f.cache, tick: { criterion: 1, check: 'bun test price-cache.test.ts: 9 pass' } },
      { item: f.cache, tick: { criterion: 2, check: 'bun test price-cache.test.ts: a changed price reads fresh' } },
      { item: f.cache, finish: { summary: 'The price API answers from the cache, and a price change empties its entry.' } },
    );
    await endRun(hub.ctx, cache.principal);

    // A record that touches the checkout page run-7f2 builds.
    const currency = keyOf(
      await ada.call('vantage_write', {
        writes: [{ address: 'SHOP', text: record("Prices show in the shopper's own currency", 5, { context: 'Shoppers abroad saw prices in a currency they do not pay in, and left at checkout.', decision: "Checkout and the cart show every price in the shopper's own currency, converted from the price cache. The checkout page never shows a price in the shop's currency alone." }) }],
        message: 'Decided today',
      }),
    );
    if (currency !== 'SHOP-5001') throw new Error(`the catch-up case names SHOP-5001, and the hub filed ${currency}`);

    // The search run met two of its four lines, then its runtime's session limit ended it.
    await act(search, { item: f.suggest, tick: { criterion: 1, check: 'bun test suggest.test.ts: a key press asks' } }, { item: f.suggest, tick: { criterion: 2, check: 'bun test suggest.test.ts: suggestions show under the box' } });
    await endRun(hub.ctx, search.principal);

    // The run removing a saved card asked Ada, and stopped until she answers.
    await act(remove, {
      item: f.remove,
      ask: '**Should a removed card stay on old receipts?**\n\nA receipt names the card an order was paid with. Removing the card can keep that line or blank it.',
      header: 'Old receipts',
      why: 'The remove step is built either way; this decides what it clears.',
      choices: [
        { label: 'Keep it', line: 'Old receipts still show the last four digits.', pick: true, because: 'A receipt is a record of what happened.' },
        { label: 'Blank it', line: 'Old receipts show no card once it is removed.' },
      ],
    });
    await endRun(hub.ctx, remove.principal);

    // The run charging a saved card needed sandbox credit only Ada can add. She added it, the hub woke the run's session, and it works again.
    const filed = await charge.call('vantage_item', { actions: [{ item: f.charge, task: { title: 'Add credit to the payment sandbox' } }] });
    const task = [...filed.matchAll(/\b(SHOPW-\d+)\b/g)].map((m) => m[1]!).find((key) => key !== f.charge);
    if (task !== 'SHOPW-13') throw new Error(`the catch-up case names the task SHOPW-13, and the hub answered: ${filed}`);
    await endRun(hub.ctx, charge.principal);
    await act(ada, { item: task, move: 'done' });
    await wakePass(hub.ctx, DEFAULT_ORG);
    await act(charge, { item: f.charge, claim: true }, { item: f.charge, move: 'building' });
  },
} satisfies Seed;
