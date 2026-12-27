/**
 * The shop's hub with the showcase job installed, fired for an outcome a
 * person reported done: two of its parts are done and released, one is
 * still being built, and an earlier outcome already has a page a person
 * made. The hub holds a before and an after picture of the price board,
 * and a note with the speed it gained.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { installJob, switchInstall } from '../../packages/hub/src/jobs/install-write.ts';
import { showcasePass } from '../../packages/hub/src/jobs/showcase.ts';
import { linkCommits } from '../../packages/hub/src/tracking/commits.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { firedRun, jobOptions, jobSecrets } from '../worlds/jobs.ts';
import { item, keyOf, plan, shop } from '../worlds/shop.ts';

const TEMPLATE = 'showcase';
const REPO = 'github.com/acme/shop';
/** A picture's first bytes: enough for the hub to keep it as one. */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');
const page = (text: string): string => Buffer.from(`<!doctype html><title>${text}</title><p>${text}</p>`).toString('base64');

export default {
  attaches: ['showcase.html'],
  options: jobOptions({ key: TEMPLATE, title: 'Showcase', runs: 'workspace', tools: 'items: machine' }),
  async seed(hub, ada) {
    const { lead, bob } = await shop(hub, ada);
    await jobSecrets(hub);
    const file = async (kind: string, title: string, body: string, labels: Record<string, string> = {}): Promise<string> => keyOf(await ada.call('vantage_write', { writes: [{ address: `shop/work/${kind}`, text: item(title, body, labels) }] }));
    const act = async (who: typeof ada, ...actions: readonly Record<string, unknown>[]): Promise<void> => {
      for (const action of actions) await who.call('vantage_item', { actions: [action] });
    };
    const expectKey = (got: string, want: string): void => {
      if (got !== want) throw new Error(`the showcase case names ${want}, and the hub filed ${got}`);
    };

    // An earlier outcome, done, with a page a person made.
    const onePage = await file('shop-roadmap', 'Checkout is one page', 'A shopper pays without a reload between steps.');
    expectKey(onePage, 'SHOPW-4');
    await act(ada, { item: onePage, move: 'reported', note: 'Shipped with the autumn release.' }, { item: onePage, attach: { name: 'showcase.html', contentType: 'text/html', data: page('Checkout is one page now, with no reload between steps.') } }, { item: onePage, showcase: { file: 'showcase.html', sentence: 'Checkout is one page now, with no reload between steps.' } });

    // The outcome the job is fired for, and its three parts.
    const prices = await file(
      'shop-roadmap',
      'Shoppers see prices in under a second',
      'A shopper who opens the price board waits three seconds today, because every price is worked out on each visit. Prices should answer from a cache, and a price change should show at once.\n\n## Done when\n- The price board answers in under a second.\n- A price change shows on the board within five seconds.\n- The sale price shows beside the list price.',
      { size: 'M' },
    );
    expectKey(prices, 'SHOPW-5');
    const cached = await file('shop-work', 'Serve the price board from a cache', 'The price board reads prices from a cache that is filled once a minute.');
    const emptied = await file('shop-work', 'Empty the cache when a price changes', 'A price change empties the cache entry for that product.');
    const sale = await file('shop-work', 'Show the sale price beside the list price', 'On the price board, an item on sale shows its sale price beside the struck list price.\n\n## Done when\n- The board shows both prices for an item on sale.\n- An item not on sale shows one price.');
    expectKey(sale, 'SHOPW-8');
    await act(ada, ...[cached, emptied, sale].map((part) => ({ item: part, link: { rel: 'part-of', target: prices } })), ...[cached, emptied, sale].map((part) => ({ item: part, hold: bob.email })));
    await act(
      bob,
      ...[cached, emptied, sale].map((part) => ({ item: part, move: 'doing' })),
      { item: cached, attach: { name: 'price-board.before.png', contentType: 'image/png', data: PNG, shot: { screen: 'Price board', when: 'before', data: 'Demo shop' } } },
      { item: cached, attach: { name: 'price-board.after.png', contentType: 'image/png', data: PNG, shot: { screen: 'Price board', when: 'after', data: 'Demo shop' } } },
      { item: cached, note: "The board's p95 went from 3.1 s to 0.4 s on the demo shop." },
      { item: cached, move: 'done' },
      { item: emptied, move: 'done' },
    );
    // The part still open runs in Ada's plan, so the outcome is now (VAN-3211).
    await plan(hub, ada, 'Sprint 1', [sale], true);
    // The two finished parts landed and went out in one release.
    const commit = (sha: string, title: string, work: string) => ({ sha: sha.repeat(40), at: new Date(Date.now() - 3 * 86_400_000).toISOString(), title, files: [{ path: 'src/cache.ts' }], work: [work], meets: [], release: { tag: 'v2.4.0', at: new Date(Date.now() - 2 * 86_400_000).toISOString() } });
    await linkCommits(hub.ctx, DEFAULT_ORG, [{ repository: REPO, branch: 'main', head: 'b'.repeat(40), commits: [commit('a', 'serve the price board from a cache', cached), commit('b', 'empty the cache on a price change', emptied)] }], new Date().toISOString());
    await act(
      ada,
      { item: prices, link: { rel: 'proof', target: onePage } },
      { item: prices, tick: { criterion: 1, check: 'load test run 88: p95 0.4 s on the demo shop' } },
      { item: prices, tick: { criterion: 2, commit: `${REPO}@${'b'.repeat(40)}` } },
      { item: prices, move: 'reported', note: 'Prices answer from the cache. The sale price follows.' },
    );

    // The showcase job is installed and on; once the work has rested, the hub fires it for the outcome.
    const install = await installJob(hub.ctx, lead.principal, { workspace: 'shop', template: TEMPLATE, trigger: { on: 'showcase' } });
    await switchInstall(hub.ctx, lead.principal, install.id, true);
    await showcasePass(hub.ctx, DEFAULT_ORG, new Date(Date.now() + 31 * 60_000));
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead });
  },
} satisfies Seed;
