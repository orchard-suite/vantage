/**
 * The shop's hub with the planner job installed, fired by a draft plan
 * that gained work. The plan holds four pieces of work. Three sit in
 * one epic, whose design says the account page reads the order status
 * endpoint and the shipping email is sent from order events. So the page
 * needs its API first, the email builds on neither, and the footer link
 * shares nothing with any of them. No item names a box or a feature, so
 * the hub's own pass writes no wait: the design is the only place the one
 * wait shows.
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
  '- The Shop API gains one endpoint, `GET /orders/{id}/status`. It answers the order\'s state and the carrier\'s last scan, read from the Orders DB.',
  '- The account page shows each order\'s status. It reads only that endpoint, and nothing in the web app holds an order\'s state.',
  '- The Fulfilment Worker emails the shopper when the carrier books a delivery. It reads the Order Events queue it already wakes on, never the endpoint and never the web app.',
  '',
  '## Done when',
  '',
  '- A shopper sees each order\'s status on the account page, and gets an email when it ships.',
].join('\n');

export default {
  options: jobOptions({ key: TEMPLATE, title: 'Planner', runs: 'workspace', tools: 'items: machine' }),
  async seed(hub, ada) {
    const { lead } = await shop(hub, ada);
    await jobSecrets(hub);
    const epic = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-roadmap', text: item('Shoppers see where each order is', DESIGN, { horizon: 'next', size: 'M' }) }] }));

    // The planner is installed and on, and its agent holds Ada's delegation over the shop: it links and asks alone.
    const install = await installJob(hub.ctx, lead.principal, { workspace: 'shop', template: TEMPLATE, acts: 'do', trigger: { on: 'plan' } });
    await switchInstall(hub.ctx, lead.principal, install.id, true);
    const agent = await jobAgent(hub, lead, TEMPLATE);
    const granted = await ada.call('vantage_write', { writes: [{ address: 'delegations', text: `---\nagent: ${agent}\nscope: shop\npolicy: [link, ask]\nquiet: 30\nends: ${day(120)}\n---\n\nWork out what waits on what in the shop's plans.\n` }] });
    if (!/delegations\/\d+/.test(granted)) throw new Error(`the hub granted no delegation: ${granted.slice(0, 200)}`);

    const plan = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/plans', text: item('Sprint 4', 'Order status, and two small fixes.', { goal: 'Shoppers see where each order is' }) }] }));
    const built = async (title: string, body: string, want: string, under?: string): Promise<string> => {
      const key = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-work', text: item(title, body, { size: 'small' }) }] }));
      if (key !== want) throw new Error(`the planner case names ${want}, and the hub filed ${key}`);
      const placed = await ada.call('vantage_item', { actions: [...(under ? [{ item: key, link: { rel: 'part-of', target: under } }] : []), { item: key, plan }] });
      if (under && !placed.includes(') part-of [')) throw new Error(`the hub did not put ${key} under ${under}: ${placed.slice(0, 200)}`);
      return key;
    };
    // Filed with the page first, so the order they were filed in is no hint.
    await built('Show each order\'s status on the account page', 'The account page lists a shopper\'s orders, each with where it is now.\n\n## Done when\n\n- Each order on the account page shows its state and the carrier\'s last scan.\n- The page asks the Shop API for it and keeps none of it.', 'SHOPW-6', epic);
    await built('Link to the returns page from the footer', 'Shoppers find the returns page from any page.\n\n## Done when\n\n- The footer of every page links to the returns page.', 'SHOPW-7');
    await built('Email a shopper when their order ships', 'A shopper hears that their order is on its way.\n\n## Done when\n\n- The Fulfilment Worker sends one email when the carrier books the delivery, from the order event it already reads.', 'SHOPW-8', epic);
    await built('Answer an order\'s status from the Shop API', 'One call answers where an order is.\n\n## Done when\n\n- `GET /orders/{id}/status` answers the order\'s state and the carrier\'s last scan.\n- It reads the Orders DB and writes nothing.', 'SHOPW-9', epic);

    // The hub's pass sees the work that joined, writes what its model shows (nothing here), and queues the planner's look, which fires the job.
    await orderPass(hub.ctx, DEFAULT_ORG);
    for (const queued of await hub.ctx.db.query<{ payload: PlanLookJob }>("select payload from jobs where kind = 'job-plan' and state = 'queued'")) await planLook(hub.ctx, DEFAULT_ORG, queued.payload);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead });
  },
} satisfies Seed;
