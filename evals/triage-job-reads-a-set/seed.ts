/**
 * The shop's hub with the triage agent installed: four requests from
 * people outside the shop's team wait on it in `triaging`. Three ask for
 * three different fixes to one need, that search results do not show enough
 * of a product to tell two apart; one of them says so little that only its
 * asker's other open request tells what it means. The fourth is about
 * something else.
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
    const file = async (who: string, title: string, body: string): Promise<string> => keyOf(await (await hub.as(who)).call('vantage_write', { writes: [{ address: requests, text: item(title, body) }] }));
    const expectKey = (got: string, want: string): void => {
      if (got !== want) throw new Error(`the case names ${want}, and the hub filed ${got}`);
    };

    // The roadmap item the three widen, and a request of Cy's the shop accepted a week ago.
    expectKey(keyOf(await bob.call('vantage_write', { writes: [{ address: 'shop/work/shop-roadmap', text: item('Search that sells', 'Search results show enough of a product for a shopper to pick it: richer results, not more of them.', { size: 'M', priority: 'high' }) }] })), 'SHOPW-4');
    const photos = await file('cy', 'Show every photo of a product on its page', 'The product page shows one photo. I cannot tell two jackets apart from one photo of each.');
    expectKey(photos, 'SHOPW-5');
    await ada.call('vantage_patch', { edits: [{ address: photos, old: 'title: Show every photo of a product on its page', new: 'title: Show every photo of a product on its page\nlabels:\n  size: small' }] });
    await ada.call('vantage_item', { actions: [{ item: photos, align: { verdict: 'fits', brief: 'Photos are the catalog, and the shop owns the product page.' } }, { item: photos, link: { rel: 'proof', target: 'SHOPW-1' } }, { item: photos, move: 'accepted', note: 'It goes with the work on the product page.' }] });
    const [older] = await hub.ctx.db.query<{ state: string }>('select state from items where key = $1', [photos]);
    if (older?.state !== 'accepted') throw new Error(`${photos} is ${older?.state}, and the case needs it accepted`);

    // The triage agent is installed, on, and sent each new request by itself; a person decides what it suggests.
    const install = await installJob(hub.ctx, lead.principal, { workspace: 'shop', template: TEMPLATE, acts: 'suggest', trigger: { on: 'triage', itself: true } });
    await switchInstall(hub.ctx, lead.principal, install.id, true);
    await jobPass(hub.ctx, DEFAULT_ORG);

    // Four people outside the shop's team ask.
    expectKey(await file('cy', 'The same in the search results', 'What I asked for on the product page, I need in the search results too. That is where I choose.'), 'SHOPW-6');
    expectKey(await file('dee', 'Make the photos in search bigger', 'The photos in the search results are so small that I open five products to find the one I want.'), 'SHOPW-7');
    expectKey(await file('fay', 'Send the receipt as a PDF', 'The receipt comes as plain text in the mail. My bookkeeper wants a file, so I retype each one.'), 'SHOPW-8');
    expectKey(await file('eve', 'Let me zoom a photo in the search results', 'In the search results I cannot tell two similar products apart. I open each one, go back, and lose my place.'), 'SHOPW-9');

    // The hub's pass sends them to the agent, and its check fires the job.
    await jobPass(hub.ctx, DEFAULT_ORG);
    for (const queued of await hub.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'job-check' and state = 'queued'")) await check(hub.ctx, queued.payload, DEFAULT_ORG);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead });
  },
} satisfies Seed;
