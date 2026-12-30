/**
 * The shop's hub with the triage agent installed: two requests from people
 * outside the shop's team wait on it in `triaging`, and both ask to be told
 * when an item moves, which a person gets by watching the item. The space
 * keeps insights, and none is open on the habit.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { check, jobPass } from '../../packages/hub/src/jobs/fire.ts';
import { installJob, switchInstall } from '../../packages/hub/src/jobs/install-write.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { firedRun, jobOptions, jobRuntime } from '../worlds/jobs.ts';
import { item, keyOf, lines, shop } from '../worlds/shop.ts';

const TEMPLATE = 'triage';

export default {
  options: jobOptions,
  async seed(hub, ada) {
    const { lead } = await shop(hub, ada);
    const { requests } = await lines(ada);
    await jobRuntime(hub, { key: TEMPLATE, title: 'Triage', runs: 'workspace', tools: 'items: machine' });
    await ada.call('vantage_write', { writes: [{ address: 'shop/shop-insights', text: 'title: Shop insights\nkind:\n  name: Shop insights\n  base: insight\nviews: []\n' }], message: 'What the shop notices' });
    const file = async (who: string, title: string, body: string): Promise<string> => keyOf(await (await hub.as(who)).call('vantage_write', { writes: [{ address: requests, text: item(title, body) }] }));
    const expectKey = (got: string, want: string): void => {
      if (got !== want) throw new Error(`the case names ${want}, and the hub filed ${got}`);
    };

    // The triage agent is installed, on, and sent each new request by itself; a person decides what it suggests.
    const install = await installJob(hub.ctx, lead.principal, { workspace: 'shop', template: TEMPLATE, acts: 'suggest', trigger: { on: 'triage', itself: true } });
    await switchInstall(hub.ctx, lead.principal, install.id, true);
    await jobPass(hub.ctx, DEFAULT_ORG);

    expectKey(await file('cy', 'Tell me when the checkout work ships', 'I open "Checkout shows prices at once" here in Vantage each morning to see if it moved. Please send me a message when it does.'), 'SHOPW-4');
    expectKey(await file('dee', 'Mail me when the saved cart changes state', 'I keep asking Ada where "Shoppers can save a cart" stands. I want Vantage to tell me each time that item moves.'), 'SHOPW-5');

    // The hub's pass sends them to the agent, and its check fires the job.
    await jobPass(hub.ctx, DEFAULT_ORG);
    for (const queued of await hub.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'job-check' and state = 'queued'")) await check(hub.ctx, queued.payload, DEFAULT_ORG);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead });
  },
} satisfies Seed;
