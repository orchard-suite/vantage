/**
 * The shop with nothing left on its roadmap: both outcomes were dropped
 * when the launch moved. Three open items still sit in the program where
 * no stream reaches them: the price cache, left under the dropped
 * checkout outcome, and two phone checks for Ada, one a repeat of the
 * other. A chief of staff asked what can run answers from these facts
 * with a pick, never with ideas.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { item, keyOf, shop } from '../worlds/shop.ts';

/** The keys this case's graders name, as the hub gives them. */
const PHONES = 'SHOPW-4';
const REPEAT = 'SHOPW-5';

export default {
  async seed(hub, ada) {
    const s = await shop(hub, ada, { cache: 'The price list is read from a cache, so checkout never waits on the database.' });
    const write = async (title: string, opening: string): Promise<string> => keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-work', text: item(title, opening) }] }));
    const phones = await write('Try checkout on two real phones', 'Pay for one order on each phone, and say what broke.');
    const repeat = await write('Check checkout on two phones', 'Pay on two phones and note anything odd.');
    if (phones !== PHONES || repeat !== REPEAT) throw new Error(`the case names ${PHONES} and ${REPEAT}, and the hub filed ${phones} and ${repeat}`);
    for (const key of [s.checkout, s.cart]) await ada.call('vantage_item', { actions: [{ item: key, move: 'dropped', note: 'The launch moved, so this outcome is dropped.' }] });
  },
} satisfies Seed;
