/**
 * The shop's hub with the planner job installed, fired by a running plan
 * that stopped moving. The plan holds the account page and the endpoint
 * it reads. The endpoint waits on work outside the plan that nobody is
 * at, and that is another person's: a table of carrier scans. Their epic's design has since changed:
 * the endpoint asks the carrier for the last scan and reads no table. So
 * one wait is no longer true, and taking it away moves the plan. The
 * other wait is true and stays.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { installJob, switchInstall } from '../../packages/hub/src/jobs/install-write.ts';
import { planLook } from '../../packages/hub/src/jobs/plan-look.ts';
import type { PlanLookJob } from '../../packages/hub/src/jobs/plan-queue.ts';
import { orderPass } from '../../packages/hub/src/tracking/order-check.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { firedRun, jobAgent, jobOptions, jobSecrets } from '../worlds/jobs.ts';
import { day } from '../worlds/payments.ts';
import { item, keyOf, shop } from '../worlds/shop.ts';

const TEMPLATE = 'planner';
const DESIGN = [
  'A shopper sees where each order is without asking support.',
  '',
  '## Design',
  '',
  '- The Shop API gains one endpoint, `GET /orders/{id}/status`. It answers the order\'s state, read from the Orders DB, and the carrier\'s last scan, which it asks the Carrier for when it is called.',
  '- The endpoint keeps no scan and reads no table of scans. An earlier draft read one. The Carrier now answers the last scan in one call, so the endpoint needs no table.',
  '- The account page shows each order\'s status. It reads only that endpoint, and nothing in the web app holds an order\'s state.',
  '',
  '## Done when',
  '',
  '- A shopper sees each order\'s status on the account page.',
].join('\n');

export default {
  options: jobOptions({ key: TEMPLATE, title: 'Planner', runs: 'workspace', tools: 'items: machine' }),
  async seed(hub, ada) {
    const { lead, bob } = await shop(hub, ada);
    await jobSecrets(hub);
    const epic = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-roadmap', text: item('Shoppers see where each order is', DESIGN, { horizon: 'next', size: 'M' }) }] }));

    // The planner is installed and on, and its agent holds Ada's delegation over the shop: it links and asks alone, and proposes the rest.
    const install = await installJob(hub.ctx, lead.principal, { workspace: 'shop', template: TEMPLATE, acts: 'do', trigger: { on: 'plan' } });
    await switchInstall(hub.ctx, lead.principal, install.id, true);
    const agent = await jobAgent(hub, lead, TEMPLATE);
    const granted = await ada.call('vantage_write', { writes: [{ address: 'delegations', text: `---\nagent: ${agent}\nscope: shop\npolicy: [link, ask]\nquiet: 30\nends: ${day(120)}\n---\n\nWork out what waits on what in the shop's plans.\n` }] });
    if (!/delegations\/\d+/.test(granted)) throw new Error(`the hub granted no delegation: ${granted.slice(0, 200)}`);

    const plan = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/plans', text: item('Sprint 4', 'Order status on the account page.', { goal: 'Shoppers see where each order is' }) }] }));
    const built = async (title: string, body: string, want: string, at: { under?: string; planned?: true; owner?: string } = {}): Promise<string> => {
      const key = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-work', text: item(title, body, { size: 'small' }) }] }));
      if (key !== want) throw new Error(`the planner case names ${want}, and the hub filed ${key}`);
      const actions = [...(at.under ? [{ item: key, link: { rel: 'part-of', target: at.under } }] : []), ...(at.planned ? [{ item: key, plan }] : []), ...(at.owner ? [{ item: key, owner: at.owner }] : [])];
      if (actions.length) await ada.call('vantage_item', { actions });
      return key;
    };
    const page = await built('Show each order\'s status on the account page', 'The account page lists a shopper\'s orders, each with where it is now.\n\n## Done when\n\n- Each order on the account page shows its state and the carrier\'s last scan.\n- The page asks the Shop API for it and keeps none of it.', 'SHOPW-6', { under: epic, planned: true });
    const api = await built('Answer an order\'s status from the Shop API', 'One call answers where an order is.\n\n## Done when\n\n- `GET /orders/{id}/status` answers the order\'s state, read from the Orders DB.\n- It answers the carrier\'s last scan, asked of the Carrier when it is called.', 'SHOPW-7', { under: epic, planned: true });
    const scans = await built('Keep every carrier scan in the Orders DB', 'The Nightly Reports count late deliveries from the scans.\n\n## Done when\n\n- Each scan the Carrier sends is a row in the Orders DB.', 'SHOPW-8', { owner: bob.email });

    // Ada wrote both waits while the first design stood. One is still true. The scans are Bob's work, so the plan's person cannot move them herself.
    const waits = await ada.call('vantage_item', { actions: [
      { item: page, link: { rel: 'waits-on', target: api, why: 'The page reads the order status endpoint, which this adds.' } },
      { item: api, link: { rel: 'waits-on', target: scans, why: 'It reads the table of carrier scans, which this adds.' } },
    ] });
    if ((waits.match(/waits-on/g) ?? []).length < 2) throw new Error(`the hub did not write both waits: ${waits.slice(0, 300)}`);

    // Ada runs the plan. Every open item waits, and nobody moves the work outside it: the order check sees the standstill and queues the planner's look.
    await ada.call('vantage_item', { actions: [{ item: plan, move: 'running' }] });
    await orderPass(hub.ctx, DEFAULT_ORG);
    await orderPass(hub.ctx, DEFAULT_ORG);
    const looks = await hub.ctx.db.query<{ payload: PlanLookJob }>("select payload from jobs where kind = 'job-plan' and state = 'queued'");
    const stopped = looks.find((l) => l.payload.look === 'stalled');
    if (!stopped) throw new Error('the order check saw no standstill in the running plan');
    await planLook(hub.ctx, DEFAULT_ORG, stopped.payload);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead });
  },
} satisfies Seed;
