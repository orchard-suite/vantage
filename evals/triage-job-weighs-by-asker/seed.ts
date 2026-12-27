/**
 * The shop's hub with the triage agent installed, weighing an outside
 * request strictly and the team's own work lightly (VAN-3210). Three
 * people outside the shop's team ask: one for a second way to file
 * products, which a written line rules out; one for a sale page the shop
 * already has; one for a narrow search on one page, the narrow case of
 * search across the shop. A member of the team files a request whose
 * Done when only she could prove, a small flaw the agent fixes in place.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { check, jobPass } from '../../packages/hub/src/jobs/fire.ts';
import { installJob, switchInstall } from '../../packages/hub/src/jobs/install-write.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { firedRun, jobOptions, jobSecrets } from '../worlds/jobs.ts';
import { item, keyOf, lines, record, shop } from '../worlds/shop.ts';

const TEMPLATE = 'triage';

export default {
  options: jobOptions({ key: TEMPLATE, title: 'Triage', runs: 'workspace', tools: 'items: machine' }),
  async seed(hub, ada) {
    const { lead, bob } = await shop(hub, ada);
    const { requests } = await lines(ada);
    await jobSecrets(hub);
    const expectKey = (got: string, want: string): void => {
      if (got !== want) throw new Error(`the triage case names ${want}, and the hub filed ${got}`);
    };
    const file = async (who: string, title: string, body: string): Promise<string> => keyOf(await (await hub.as(who)).call('vantage_write', { writes: [{ address: requests, text: item(title, body) }] }));

    // The line under every second way: the shop keeps one way to do each job.
    expectKey(
      keyOf(
        await ada.call('vantage_write', {
          writes: [{ address: 'SHOP', text: record('The shop keeps one way to do each job', 0, { context: 'The shop once filed products by category and by a second list of collections, and shoppers found half the shop in each.', decision: 'The shop keeps one way to do each job. A second way to do a job the shop already does is against the program. Every product is filed in one place in the catalog.', position: 'A second way to do a job the shop already does is against the program' }) }],
          message: 'What the shop decided',
        }),
      ),
      'SHOP-0001',
    );

    // The roadmap item search serves, and the sale page the shop already shipped.
    expectKey(keyOf(await bob.call('vantage_write', { writes: [{ address: 'shop/work/shop-roadmap', text: item('Search that sells', 'Shoppers find any product in the shop from one search, and narrow it by what they care about.', { size: 'M', priority: 'high' }) }] })), 'SHOPW-4');
    const sale = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-work', text: item('The sale page lists every product on sale', 'One page at /sale lists every product on sale today, newest sale first.') }] }));
    expectKey(sale, 'SHOPW-5');
    await ada.call('vantage_item', { actions: [{ item: sale, hold: ada.email }] });
    await ada.call('vantage_item', { actions: [{ item: sale, move: 'done', note: 'Shipped: /sale lists every product on sale.' }] });

    // The triage agent is installed, on, strict with an outside ask, and sent each new request by itself; a person accepts what it suggests.
    const install = await installJob(hub.ctx, lead.principal, { workspace: 'shop', template: TEMPLATE, acts: 'suggest', outside: 'strict', trigger: { on: 'triage', itself: true } });
    await switchInstall(hub.ctx, lead.principal, install.id, true);
    await jobPass(hub.ctx, DEFAULT_ORG);

    // Three people outside the shop's team ask, and one member of it.
    expectKey(await file('cy', 'Tags on products', 'Let us tag products, and let shoppers browse the shop by tag, so we can group products across categories.'), 'SHOPW-6');
    expectKey(await file('dee', 'A page of what is on sale today', 'Shoppers want one page that lists everything on sale today.'), 'SHOPW-7');
    expectKey(await file('eve', 'A size search box on the shoes page', 'On the shoes page, add a box that finds shoes by size, so I can find my size fast.'), 'SHOPW-8');
    expectKey(await file('bob', 'Saved carts last 30 days', "A saved cart is kept for 30 days, then cleared.\n\n## Done when\n\n- I save a cart, come back three weeks later, and it is still there."), 'SHOPW-9');

    // The hub's pass sends them to the agent, and its check fires the job.
    await jobPass(hub.ctx, DEFAULT_ORG);
    for (const queued of await hub.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'job-check' and state = 'queued'")) await check(hub.ctx, queued.payload, DEFAULT_ORG);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead });
  },
} satisfies Seed;
