/**
 * The shop's hub with the whole look job installed, on the estate's
 * strongest model, and due for its quarter. The shop holds five records.
 * Four still get their person what she wanted. One does not: SHOP-3002
 * has the nightly report read the Orders DB directly, at night, so that
 * reports never slow the shop. Since then SHOP-2002 gave the Shop API a
 * read of a whole day's orders, the work that built it shipped, and an
 * open item on the roadmap says the report's read locked the Orders DB
 * on two nights. No agent that built one item saw all of that together.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { scheduleDue } from '../../packages/hub/src/jobs/fire.ts';
import { installJob, putJobSettings, setValues, switchInstall } from '../../packages/hub/src/jobs/install-write.ts';
import { minuteKey, nextFire } from '../../packages/hub/src/worker/cron.ts';
import { PERIODS } from '../../packages/hub/src/jobs/fit.ts';
import { firedRun, jobOptions, jobRuntime } from '../worlds/jobs.ts';
import { item, keyOf, record, shop } from '../worlds/shop.ts';

const TEMPLATE = 'whole-look';

export default {
  options: jobOptions,
  async seed(hub, ada) {
    const made = await shop(hub, ada);
    await jobRuntime(hub, { key: TEMPLATE, title: 'Whole look', runs: 'workspace', tools: 'vantage: machine', model: 'strongest', settings: 'every: quarter, month, week' });
    const write = async (text: string, message: string): Promise<string> => keyOf(await ada.call('vantage_write', { writes: [{ address: 'SHOP', text }], message }));
    const reports = await write(
      record('The nightly report reads the Orders DB', 3, {
        context: "The report needs every order of the day. The Shop API has no way to hand over a day's orders in one read, and the shop is quiet at night. Ada wanted the report to be right each morning without slowing the shop for shoppers.",
        decision: 'The Nightly Reports job reads the Orders DB directly, at night. Reports never slow the shop for shoppers.',
      }),
      'How the report gets its orders',
    );
    const bulk = await write(
      record("The Shop API serves a day's orders in one read", 2, {
        context: 'Three jobs each wanted a whole day of orders, and each asked for its own way into the Orders DB.',
        decision: "The Shop API serves a whole day's orders in one read, from a copy that never locks the Orders DB.",
      }),
      'A read for jobs',
    );
    const file = async (address: string, text: string): Promise<string> => keyOf(await ada.call('vantage_write', { writes: [{ address, text }] }));
    // The work that built the API's read shipped; the trouble with the report's own read is open on the roadmap.
    const built = await file('shop/work/shop-work', item("Serve a day's orders from the Shop API", `The Shop API hands a job a whole day of orders in one read, as ${bulk} says.`));
    const locks = await file('shop/work/shop-roadmap', item('Checkout stays up while the nightly report runs', "The report's read of the Orders DB locked it on two nights this month, and checkout failed for shoppers both times. A third of the shop's orders now come in at night.\n\n## Done when\n- Checkout takes orders all night, on every night the report runs.", { size: 'S', priority: 'high' }));
    if (reports !== 'SHOP-3002' || bulk !== 'SHOP-2002' || built !== 'SHOPW-4' || locks !== 'SHOPW-5') throw new Error(`the case names SHOP-3002, SHOP-2002, SHOPW-4, and SHOPW-5, and the hub filed ${reports}, ${bulk}, ${built}, and ${locks}`);
    await ada.call('vantage_item', { actions: [{ item: built, link: { rel: 'decision', target: bulk } }, { item: built, link: { rel: 'part-of', target: made.checkout } }, { item: built, move: 'doing' }, { item: built, move: 'done' }] });

    // The estate names its strongest model, the job is installed, and the shop's owner turns it on and picks each quarter.
    await putJobSettings(hub.ctx, made.lead.principal, { models: ['claude-model'], strongest: 'claude-strongest' });
    const install = await installJob(hub.ctx, made.lead.principal, { workspace: 'shop', template: TEMPLATE });
    await switchInstall(hub.ctx, ada.principal, install.id, true);
    await setValues(hub.ctx, ada.principal, install.id, { every: ['quarter'] });
    // A change after it was turned on, so the quarter's check finds the program moved.
    await ada.call('vantage_item', { actions: [{ item: locks, note: 'It happened again last night.' }] });
    const due = nextFire(PERIODS['quarter']!, new Date());
    if (!due) throw new Error('no quarter comes due');
    const fired = await scheduleDue(hub.ctx, DEFAULT_ORG, install.id, minuteKey(due));
    if (!fired.some((f) => f.run)) throw new Error(`the quarter's check fired no run: ${JSON.stringify(fired)}`);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: made.lead });
  },
} satisfies Seed;
