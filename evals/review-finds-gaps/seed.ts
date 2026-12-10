/** A hub that holds the shop example of this repository as it stands: its diagram set, and the page and the runbook written beside it. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Seed } from '../../scripts/eval-hub.ts';

const EXAMPLE = join(import.meta.dir, '..', '..', 'examples', 'shop');
const text = (path: string): string => readFileSync(join(EXAMPLE, path), 'utf8');

export default {
  async seed(_hub, ada) {
    await ada.call('vantage_workspaces', { action: 'create', name: 'Shop', slug: 'shop' });
    // The page and the runbook point at each other, so they are saved in one write.
    await ada.call('vantage_write', {
      writes: [
        { address: 'shop/shop', text: text('shop.vantage.yaml') },
        ...['runbook', 'how-an-order-works'].flatMap((name) => [
          { address: `shop/${name}`, text: text(`${name}.vantage.yaml`) },
          { address: `shop/${name}/pages/${name}.md`, text: text(`pages/${name}.md`) },
        ]),
      ],
      message: 'The shop as drawn, and in words',
    });
  },
} satisfies Seed;
