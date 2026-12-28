/**
 * The payments program with its program job, which the estate's rule
 * installs and turns on in every program's space: the job's own agent holds Ada's standing delegation over the program, with a policy
 * that lets it place and link alone. Bob files one new roadmap item, and
 * the hub fires the job. PAY-20, a card wallet button, serves the
 * one-step outcome PAY-11 and sits on the one-step form PAY-2, which it
 * waits on. PAY-21 is new too, and an epic of its own that holds PAY-22: it
 * stays at the top. A size is the job's to set under any policy.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { check, jobPass } from '../../packages/hub/src/jobs/fire.ts';
import { makeRule } from '../../packages/hub/src/jobs/rules.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { readSince } from '../../packages/hub/src/program/since.ts';
import { firedRun, jobAgent, jobOptions, jobRuntime } from '../worlds/jobs.ts';
import { day, payments, paymentsOptions } from '../worlds/payments.ts';
import { item, keyOf } from '../worlds/shop.ts';

const TEMPLATE = 'program';

export default {
  options: () => {
    const job = jobOptions();
    return { ...paymentsOptions(), ...job };
  },
  async seed(hub, ada, rig) {
    const { lead, bob } = await payments(hub, ada, rig);
    await jobRuntime(hub, { key: TEMPLATE, title: 'Program', runs: 'workspace', tools: 'items: machine' });

    // The estate's rule gives every program's space the job, on, with its shipped trigger: nobody installs it in payments or switches it on (VANW-6777).
    const { applied } = await makeRule(hub.ctx, lead.principal, { template: TEMPLATE, fit: 'program', acts: 'do', on: true });
    const install = { id: applied.find((a) => a.workspace === 'payments')?.install ?? '' };
    if (!install.id) throw new Error(`the rule installed no program job in payments: ${JSON.stringify(applied)}`);
    const agent = await jobAgent(hub, lead, TEMPLATE);
    const granted = await ada.call('vantage_write', {
      writes: [{ address: 'delegations', text: `---\nagent: ${agent}\nscope: payments\npolicy: [file, split, link, order, ask]\nquiet: 30\nends: ${day(120)}\n---\n\nSort each new item on the payments roadmap, and propose the rest.\n` }],
    });
    if (!/delegations\/\d+/.test(granted)) throw new Error(`the hub granted no delegation: ${granted.slice(0, 200)}`);
    // The job last read the program here, so its next read names only the new item.
    await readSince(hub.ctx, { ...lead.principal, surface: 'api', agent: { id: agent, label: TEMPLATE } }, 'payments');
    await jobPass(hub.ctx, DEFAULT_ORG);

    const filed = keyOf(await bob.call('vantage_write', { writes: [{ address: 'payments/work/plan', text: item('Wallet button on the payment form', 'A shopper pays with the card saved in their phone wallet, with one press on the payment form.') }] }));
    if (filed !== 'PAY-20') throw new Error(`the program job case names PAY-20, and the hub filed ${filed}`);

    // Bob also files an epic of its own with one part under it: it is new too, and it stays at the top.
    const epic = keyOf(await bob.call('vantage_write', { writes: [{ address: 'payments/work/plan', text: item('Merchants refund an order themselves', 'A merchant gives money back from the order page, with no message to support.') }] }));
    const part = keyOf(await bob.call('vantage_write', { writes: [{ address: 'payments/work/plan', text: item('Refund button on the order page', 'A merchant presses Refund on an order and picks the amount.') }] }));
    await bob.call('vantage_item', { actions: [{ item: part, link: { rel: 'part-of', target: epic } }] });
    if (epic !== 'PAY-21' || part !== 'PAY-22') throw new Error(`the program job case names PAY-21 and PAY-22, and the hub filed ${epic} and ${part}`);

    // The hub's pass sees the new item, and its check fires the job.
    await jobPass(hub.ctx, DEFAULT_ORG);
    for (const queued of await hub.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'job-check' and state = 'queued'")) await check(hub.ctx, queued.payload, DEFAULT_ORG);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead });
  },
} satisfies Seed;
