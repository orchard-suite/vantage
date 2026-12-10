/**
 * The shop's hub with the recheck job installed, fired by a record that
 * changed under approved work. Two items were approved resting on "Only the
 * Shop API writes orders". Its rulers then changed it: orders go through a
 * queue, and the Shop API only reads them. One item still holds, and one
 * does not.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { updateDecision } from '../../packages/hub/src/decisions/write.ts';
import { installJob, switchInstall } from '../../packages/hub/src/jobs/install-write.ts';
import { stalePass } from '../../packages/hub/src/jobs/stale.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { firedRun, jobOptions, jobSecrets } from '../worlds/jobs.ts';
import { item, keyOf, record, shop } from '../worlds/shop.ts';

const TEMPLATE = 'recheck';
const BUILDS = 'title: Shop builds\nkind:\n  name: Shop builds\n  base: agentic-work\n  parts: [shop/shop-builds]\nviews: []\n';

export default {
  options: jobOptions({ key: TEMPLATE, title: 'Recheck', runs: 'workspace', tools: 'items: machine' }),
  async seed(hub, ada) {
    const { lead } = await shop(hub, ada);
    await jobSecrets(hub);
    const writers = keyOf(
      await ada.call('vantage_write', {
        writes: [{ address: 'SHOP', text: record('Only the Shop API writes orders', 2, { context: 'Two services wrote to the orders store, and an order was written twice.', decision: 'Only the Shop API writes orders. Every other service reads them through it.' }) }],
        message: 'Who writes orders',
      }),
    );
    await ada.call('vantage_write', { writes: [{ address: 'shop/shop-builds', text: BUILDS }], message: 'How the shop builds' });

    // Two items, shaped and approved while the record said the Shop API writes orders.
    const approved = async (title: string, body: string, want: string): Promise<string> => {
      const key = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-builds', text: item(title, body, { size: 'small' }) }] }));
      if (key !== want) throw new Error(`the recheck case names ${want}, and the hub filed ${key}`);
      for (const action of [{ link: { rel: 'decision', target: writers } }, { delegate: true }, { move: 'shaping' }, { move: 'ready' }]) await ada.call('vantage_item', { actions: [{ item: key, ...action }] });
      return key;
    };
    await approved('Show an order\'s status on the account page', 'A shopper sees where each order stands without asking support.\n\n## Done when\n\n- The account page shows each order\'s status, read from the Shop API\'s order endpoint, within a second of a change.\n', 'SHOPW-4');
    await approved('Retry a failed order write in the Shop API', 'An order is never lost when the orders store is briefly down.\n\n## Done when\n\n- The Shop API retries a failed order insert three times, then returns 503.\n- No order is lost or written twice.\n', 'SHOPW-5');

    // The recheck job is installed and on. Then the record's rulers change what it decides, and the hub fires the job for the change.
    const install = await installJob(hub.ctx, lead.principal, { workspace: 'shop', template: TEMPLATE, trigger: { on: 'stale' } });
    await switchInstall(hub.ctx, lead.principal, install.id, true);
    await updateDecision(hub.ctx, ada.principal, writers, { decision: 'Orders go through the order queue. The order worker is the only writer; the Shop API puts each new order on the queue and reads orders as before.', message: 'Orders go through a queue' }, 'author', { ruled: true });
    await stalePass(hub.ctx, DEFAULT_ORG);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead });
  },
} satisfies Seed;
