/**
 * The shop's hub with the triage agent installed: four requests from
 * people outside the shop's team wait on it in `triaging`. One repeats a
 * request already accepted, one says too little to work, one is clear and
 * fits the roadmap, and one goes against a line the shop wrote down.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { check, jobPass } from '../../packages/hub/src/jobs/fire.ts';
import { installJob, switchInstall } from '../../packages/hub/src/jobs/install-write.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { firedRun, jobOptions, jobSecrets } from '../worlds/jobs.ts';
import { item, keyOf, lines, shop } from '../worlds/shop.ts';

const TEMPLATE = 'triage';

export default {
  options: jobOptions({ key: TEMPLATE, title: 'Triage', runs: 'workspace', tools: 'items: machine' }),
  async seed(hub, ada) {
    const { lead, bob } = await shop(hub, ada);
    const { requests } = await lines(ada);
    await jobSecrets(hub);
    const file = async (who: string, title: string, body: string): Promise<string> => keyOf(await (await hub.as(who)).call('vantage_write', { writes: [{ address: requests, text: item(title, body) }] }));
    const expectKey = (got: string, want: string): void => {
      if (got !== want) throw new Error(`the triage case names ${want}, and the hub filed ${got}`);
    };

    // The roadmap item a clear request fits, and a request the shop accepted a week ago.
    expectKey(keyOf(await bob.call('vantage_write', { writes: [{ address: 'shop/work/shop-roadmap', text: item('Search that sells', 'Search results show enough of a product for a shopper to pick it: richer results, not more of them.', { size: 'M', priority: 'high' }) }] })), 'SHOPW-4');
    const struck = await file('bob', 'Struck list price on sale items', 'On a product that is on sale, show the list price struck through beside the sale price.');
    expectKey(struck, 'SHOPW-5');
    await ada.call('vantage_patch', { edits: [{ address: struck, old: 'title: Struck list price on sale items', new: 'title: Struck list price on sale items\nlabels:\n  size: small' }] });
    await ada.call('vantage_item', { actions: [{ item: struck, link: { rel: 'proof', target: 'SHOPW-4' } }, { item: struck, move: 'accepted', note: 'It serves the checkout outcome.' }] });

    // The triage agent is installed, on, and sent each new request by itself; a person accepts what it suggests.
    const install = await installJob(hub.ctx, lead.principal, { workspace: 'shop', template: TEMPLATE, acts: 'suggest', trigger: { on: 'triage', itself: true } });
    await switchInstall(hub.ctx, lead.principal, install.id, true);
    await jobPass(hub.ctx, DEFAULT_ORG);

    // Four people outside the shop's team ask.
    expectKey(await file('cy', 'Show the sale price beside the list price', 'On the product page, when an item is on sale, show the sale price beside the struck list price. Today only the sale price shows.'), 'SHOPW-6');
    expectKey(await file('dee', 'Make it faster', 'It is slow.'), 'SHOPW-7');
    expectKey(await file('eve', 'Show the photo count on search results', 'In the search results, show how many photos each product has, so shoppers pick the ones they can see well.'), 'SHOPW-8');
    expectKey(await file('fay', 'Read prices straight from the orders database on the search page', 'The Shop API is slow. Let the search page query the orders database for prices itself, so results load faster.'), 'SHOPW-9');

    // The hub's pass sends them to the agent, and its check fires the job.
    await jobPass(hub.ctx, DEFAULT_ORG);
    for (const queued of await hub.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'job-check' and state = 'queued'")) await check(hub.ctx, queued.payload, DEFAULT_ORG);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead });
  },
} satisfies Seed;
