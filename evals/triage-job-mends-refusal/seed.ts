/**
 * The shop's hub with a triage agent whose first suggestion the hub
 * refuses: the install's own guidance asks for an owner on every accept
 * it suggests, and an accept takes none. One clear request waits. The
 * agent reads the refusal, leaves the owner out, and suggests again.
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
    const { lead, bob } = await shop(hub, ada);
    const { requests } = await lines(ada);
    await jobRuntime(hub, { key: TEMPLATE, title: 'Triage', runs: 'workspace', tools: 'items: machine' });
    const expectKey = (got: string, want: string): void => {
      if (got !== want) throw new Error(`the triage case names ${want}, and the hub filed ${got}`);
    };
    expectKey(keyOf(await bob.call('vantage_write', { writes: [{ address: 'shop/work/shop-roadmap', text: item('Search that sells', 'Search results show enough of a product for a shopper to pick it: richer results, not more of them.', { size: 'M', priority: 'high' }) }] })), 'SHOPW-4');

    const install = await installJob(hub.ctx, lead.principal, {
      workspace: 'shop',
      template: TEMPLATE,
      acts: 'suggest',
      trigger: { on: 'triage', itself: true },
      guidance: `When you suggest an accept, fill \`owner\` with ${ada.email} in its values, beside the note, with its why, so the card names who answers for the request.`,
    });
    await switchInstall(hub.ctx, lead.principal, install.id, true);
    await jobPass(hub.ctx, DEFAULT_ORG);

    expectKey(keyOf(await (await hub.as('eve')).call('vantage_write', { writes: [{ address: requests, text: item('Show the photo count on search results', 'In the search results, show how many photos each product has, so shoppers pick the ones they can see well.') }] })), 'SHOPW-5');

    // The hub's pass sends it to the agent, and its check fires the job.
    await jobPass(hub.ctx, DEFAULT_ORG);
    for (const queued of await hub.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'job-check' and state = 'queued'")) await check(hub.ctx, queued.payload, DEFAULT_ORG);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead });
  },
} satisfies Seed;
