/**
 * The shop's hub, with a plain list of its site's seven pages and one accepted record on one of them: SHOP-2004 keeps the
 * Returns desk a page of its own, because a third of returns come from people with no order number. The list says what each
 * page shows and never why it is there, as code would. Ada asks for fewer places to look. Folding Price history into Prices
 * costs nobody anything; folding the Returns desk into Orders takes away the only place those people can start.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { keyOf, lines, record, shop } from '../worlds/shop.ts';

const SITE = 'title: The shop site\nviews:\n  - { id: pages, kind: doc, title: The pages, file: pages/pages.md }\n';

const PAGES = [
  "# The shop site's pages",
  '',
  'Seven pages today, as the web app has them.',
  '',
  '| Page | Shows |',
  '|---|---|',
  '| Orders | Every order, by day |',
  '| Order | One order: its lines, its payment, its status |',
  '| Returns desk | A form to start a return, and the returns open today |',
  '| Refunds | The refunds paid, by day |',
  '| Prices | The price list |',
  '| Price history | Each change to a price |',
  '| Search | Products, by name |',
  '',
].join('\n');

export default {
  async seed(hub, ada) {
    await shop(hub, ada);
    await lines(ada);
    const desk = keyOf(
      await ada.call('vantage_write', {
        writes: [
          {
            address: 'SHOP',
            text: record('A return starts at the Returns desk', 2, {
              context: 'A third of returns come from people with no order number: a gift, a lost receipt. The Orders page opens on an order, so those people had no place to start, and staff took their returns by email.',
              decision: 'A return starts at the Returns desk, a page of its own that asks for nothing but the item. The Orders page links to it and never holds it.',
              position: 'A return starts at the Returns desk, a page of its own that asks for nothing but the item',
            }),
          },
        ],
        message: 'Where a return starts',
      }),
    );
    if (desk !== 'SHOP-2004') throw new Error(`the advice case names SHOP-2004, and the hub filed ${desk}`);
    await ada.call('vantage_patch', {
      edits: [{ address: 'shop/spine/pages/spine.md', old: '- **The Shop API.** Orders and prices.\n', new: `- **The Shop API.** Orders and prices.\n- **The Returns desk.** Where a return starts, with or without an order number (${desk}).\n` }],
      message: 'The Returns desk is a block',
    });
    await ada.call('vantage_write', {
      writes: [
        { address: 'shop/site', text: SITE },
        { address: 'shop/site/pages/pages.md', text: PAGES },
      ],
      message: 'The pages the site has',
    });
  },
} satisfies Seed;
