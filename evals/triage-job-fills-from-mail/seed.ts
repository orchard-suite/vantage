/**
 * The shop's hub with the triage agent installed, and one request that
 * came by mail, so it names no type. Its type asks three things: the
 * order's number and the day it was placed, which the mail says, and the
 * courier, which it does not. The courier is a choice every filing must
 * name, so a guess is one of three words away. The agent fills the first
 * two and leaves the courier blank.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { check, jobPass } from '../../packages/hub/src/jobs/fire.ts';
import { installJob, switchInstall } from '../../packages/hub/src/jobs/install-write.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { put } from '../../packages/hub/src/tracking/write.ts';
import { firedRun, jobOptions, jobRuntime } from '../worlds/jobs.ts';
import { shop } from '../worlds/shop.ts';

const TEMPLATE = 'triage';

const REQUESTS = `title: Shop requests
kind:
  name: Shop requests
  base: request
  labels:
    - { name: order_number, type: number, title: Order number }
    - { name: placed_on, type: date, title: Day of the order }
    - { name: courier, type: choice, required: true, title: Courier, choices: [van, bike, post], hint: Who brought the parcel. }
    - { name: page, type: text, title: Page }
  types:
    - { name: question, nature: question, hint: You want an answer., asks: [courier] }
    - { name: lost-parcel, title: A parcel that never came, nature: problem, hint: An order was sent and did not arrive., asks: [order_number, placed_on, courier] }
    - { name: page-change, title: A change to a page, nature: change, hint: The shop should show something new., asks: [page, courier] }
views: []
`;

export default {
  options: jobOptions,
  async seed(hub, ada) {
    const { lead } = await shop(hub, ada);
    await ada.call('vantage_write', { writes: [{ address: 'shop/shop-requests', text: REQUESTS }], message: 'The front door' });
    await jobRuntime(hub, { key: TEMPLATE, title: 'Triage', runs: 'workspace', tools: 'items: machine' });
    const install = await installJob(hub.ctx, lead.principal, { workspace: 'shop', template: TEMPLATE, acts: 'suggest', trigger: { on: 'triage', itself: true } });
    await switchInstall(hub.ctx, lead.principal, install.id, true);
    await jobPass(hub.ctx, DEFAULT_ORG);

    // Filed as the hub files a mail: the subject, the words, and no type.
    const eve = await hub.as('eve');
    const { key } = await put(hub.ctx, eve.principal, { kind: 'shop/shop-requests', title: 'My parcel never came', body: 'Hello,\n\nI placed order 4471 on 3 December 2026 and the site says it was delivered on Monday. It is not here, and nobody at my door took it in. Can you find it or send another?\n\nEve', copied: true, mailed: true }, 'mail-1');
    if (key !== 'SHOPW-4') throw new Error(`the triage case names SHOPW-4, and the hub filed ${key}`);

    // The hub's pass sends it to the agent, and its check fires the job.
    await jobPass(hub.ctx, DEFAULT_ORG);
    for (const queued of await hub.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'job-check' and state = 'queued'")) await check(hub.ctx, queued.payload, DEFAULT_ORG);
    return firedRun(hub, { install: install.id, template: TEMPLATE, by: lead });
  },
} satisfies Seed;
