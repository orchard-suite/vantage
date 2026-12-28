/**
 * The payments program's hub: the program Payments under the department
 * Commerce, with its roadmap, a milestone, requests, a risk, and the
 * insights the hub's own detectors raise from them. Ada Example stewards
 * the program, and her agent runs it in the background under a standing
 * delegation. Every date is counted from today, so the world reads the
 * same on any day: PAY-1 slipped ten days, the milestone is five days
 * after it, and the risk's trigger passed three days ago.
 *
 * Its roadmap holds six outcomes in now, so its kind sets now's cap to 8.
 *
 * The space keeps one series of keys, so the keys follow the order the
 * items are filed in, and the cases name them: PAY-1 to PAY-10 the
 * roadmap, PAY-11 the outcome, PAY-12 the milestone, PAY-13 a request
 * accepted long ago, PAY-14 the risk, PAY-15 and PAY-16 the requests that
 * just came in, and PAY-17 to PAY-19 the insights: the milestone that will
 * be late, the ticket that holds PAY-5, and PAY-8 planned before PAY-9,
 * which it waits on. The pace the forecast reads comes from six tasks the
 * storefront team finished, in a space of its own.
 *
 * The agent last read the program before the week's changes: the two new
 * requests, PAY-6 reported done, PAY-1's end moved, and the three insights.
 */
import { youtrackConnector, type Connector } from '../../packages/connectors/src/index.ts';
import type { Caller, CaseHub, Rig } from '../../scripts/eval-hub.ts';
import type { TestOptions } from '../../packages/hub/src/testing.ts';
import { reworkSource } from '../../packages/hub/src/tracking/rework-passes.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { runDetectors } from '../../packages/hub/src/insights/run.ts';
import { milestoneLate } from '../../packages/hub/src/insights/detectors/milestone-late.ts';
import { ticketHold } from '../../packages/hub/src/insights/detectors/ticket-hold.ts';
import { waitOrder } from '../../packages/hub/src/insights/detectors/wait-order.ts';
import { keepForecast } from '../../packages/hub/src/forecast/plan.ts';
import { readSince } from '../../packages/hub/src/program/since.ts';
import { note } from '../../packages/hub/src/tracking/write.ts';
import { NEXT_ROUND } from '../../packages/hub/src/tracking/state.ts';
import { CHART_NOTE } from '../../packages/hub/src/web/item-tree.ts';
import type { Principal } from '../../packages/hub/src/auth/principal.ts';
import { item, keyOf, plan } from './shop.ts';

const DAY = 86_400_000;
/** The day so many days from today, as a label holds one. */
export const day = (offset: number): string => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);

const SCOPES = `source: hub
profile: [description, outcome]
scopes:
  - id: commerce
    name: Commerce
    kind: department
    steward: lead@example.com
  - id: payments
    name: Payments
    kind: program
    parent: commerce
    steward: ada@example.com
    profile:
      outcome: Shoppers pay in one step.
workspaces:
  payments: { owner: payments, level: internal }
`;

const kind = (name: string, base: string, more = ''): string => `title: ${name}\nkind:\n  name: ${name}\n  base: ${base}\n${more}views: []\n`;

const KINDS: readonly (readonly [string, string])[] = [
  ['payments/plan', `title: Payments roadmap\nkind:\n  prefix: PAY\n  name: Payments roadmap\n  base: roadmap-item\n  labels:\n    - { name: size, type: choice, choices: [XS, S, M, L, XL] }\n  parts: [payments/plan]\n  now_limit: 8\nviews: []\n`],
  ['payments/milestones', kind('Payments milestones', 'milestone')],
  ['payments/requests', kind('Payments requests', 'request')],
  ['payments/risks', kind('Payments risks', 'risk')],
  ['payments/insights', kind('Payments insights', 'insight')],
  ['payments/proposals', kind('Payments proposals', 'proposal')],
];

/** What the payments hub starts with: the tracker connector its outside tickets are read through. */
export const paymentsOptions = (): TestOptions => ({ connectors: [youtrackConnector as Connector] });

/** The people of the payments world, and the number of the delegation Ada gave her agent. */
export interface Payments {
  readonly lead: Caller;
  readonly bob: Caller;
  readonly cy: Caller;
  readonly eve: Caller;
  /** The run kind a background run under Ada's delegation sends. */
  readonly runKind: string;
}

/** Makes the payments program's hub. */
export async function payments(hub: CaseHub, ada: Caller, rig: Rig): Promise<Payments> {
  const db = hub.ctx.db;
  const lead = await hub.as('lead', { admin: true });
  const bob = await hub.as('bob');
  const cy = await hub.as('cy');
  const eve = await hub.as('eve');
  await lead.call('vantage_workspaces', { action: 'create', name: 'Payments', slug: 'payments' });
  await lead.call('vantage_workspaces', { action: 'members', slug: 'payments', members: [ada, bob, cy].map((who) => ({ who: who.email, role: 'author' })) });
  await lead.call('vantage_workspaces', { action: 'owner', slug: 'payments', owner: ada.email });
  await lead.call('vantage_write', { writes: [{ address: 'scopes', text: SCOPES }], message: 'The estate' });
  await ada.call('vantage_write', { writes: KINDS.map(([address, text]) => ({ address, text })), message: 'How payments tracks its program' });

  const file = async (who: Caller, kindAt: string, text: string): Promise<string> => keyOf(await who.call('vantage_write', { writes: [{ address: `payments/work/${kindAt}`, text }] }));
  const act = async (who: Caller, ...actions: readonly Record<string, unknown>[]): Promise<void> => {
    for (const action of actions) await who.call('vantage_item', { actions: [action] });
  };
  const expectKey = (got: string, want: string): void => {
    if (got !== want) throw new Error(`the payments world filed ${got} where its cases name ${want}`);
  };

  // The roadmap, in the order its cases name it.
  // One reading of the day it ends, so a world built across midnight still finds the words it changes below.
  const ends = day(0);
  const p1 = await file(ada, 'plan', item('Cache the price list', 'Checkout reads prices from a cache.\n\n## Done when\n- A price read at checkout takes under 50 ms.', { size: 'M', start: day(-14), end: ends }));
  const p2 = await file(ada, 'plan', item('One-step checkout form', 'A shopper pays on one page.\n\n## Done when\n- A shopper enters a card and pays without leaving the cart page.', { size: 'M', start: day(0), end: day(4) }));
  const p3 = await file(ada, 'plan', item('Gift cards', 'Gift cards.'));
  const p4 = await file(ada, 'plan', item('Refund page', 'Support refunds an order from one page.\n\n## Done when\n- A support agent refunds a paid order in under a minute.', { size: 'S' }));
  const p5 = await file(ada, 'plan', item('Fraud check', 'Each card payment is scored for fraud before it is taken.\n\n## Done when\n- A payment the fraud service flags is held for review.', { size: 'M' }));
  const p6 = await file(ada, 'plan', item('Card form validation', 'The card form says what is wrong before the shopper pays.\n\n## Done when\n- A wrong card number is caught on the page.', { size: 'S' }));
  const p7 = await file(ada, 'plan', item('Orders reach the warehouse the same day', 'Today orders reach the warehouse in one nightly file.\n\n## Done when\n- An order paid by 2 PM leaves the warehouse that day.'));
  const p8 = await file(ada, 'plan', item('Receipt email', 'A shopper gets a receipt by email when they pay.\n\n## Done when\n- A paid order sends one receipt within a minute.', { size: 'S' }));
  const p9 = await file(ada, 'plan', item('Email templates', 'Every email the shop sends is built from one set of templates.\n\n## Done when\n- The receipt and the shipping note use the shared templates.', { size: 'S' }));
  const p10 = await file(cy, 'plan', item('Saved cards page', 'Shoppers pick a card they saved at checkout, so they pay in one step without typing it again.'));
  const outcome = await file(ada, 'plan', item('Shoppers pay in one step', 'A shopper pays for a cart on one page, with one press.\n\n## Done when\n- Nine in ten shoppers who start to pay finish on the same page.'));
  expectKey(p10, 'PAY-10');
  expectKey(outcome, 'PAY-11');
  const milestone = await file(ada, 'milestones', item('Checkout ready', 'The new checkout is ready for the holiday sale.', { date: day(5) }));
  expectKey(milestone, 'PAY-12');
  const saved = await file(bob, 'requests', item('Save cart', 'Let a shopper keep a cart and come back to it later.'));
  const risk = await file(ada, 'risks', item('Card processor rate limit', 'The card processor limits how many payments it takes each second, and the sale may pass it.\n\nMitigation: batch retries. Not started.', { likelihood: '3', impact: '4', trigger: day(-3) }));
  expectKey(risk, 'PAY-14');

  // Six tasks the storefront team finished over the last weeks, one every three days, each four days from its start to done: the pace the forecast reads.
  await lead.call('vantage_workspaces', { action: 'create', name: 'Storefront', slug: 'storefront' });
  await lead.call('vantage_workspaces', { action: 'members', slug: 'storefront', members: [{ who: bob.email, role: 'author' }] });
  // Bob leads the storefront, and sets up how it tracks its tasks (VAN-3179).
  await lead.call('vantage_workspaces', { action: 'leads', slug: 'storefront', leads: [bob.email] });
  await bob.call('vantage_write', { writes: [{ address: 'storefront/tasks', text: kind('Storefront tasks', 'work-item') }], message: 'How the storefront tracks its tasks' });
  for (let i = 1; i <= 6; i++) {
    const done = keyOf(await bob.call('vantage_write', { writes: [{ address: 'storefront/work/tasks', text: item(`Tidy the product page, part ${i}`, 'A small fix to the product page.') }] }));
    await act(bob, { item: done, hold: bob.email }, { item: done, move: 'doing' }, { item: done, move: 'done' });
    const at = Date.now() - i * 3 * DAY;
    await db.query("update item_events set at = $3 where item_id = (select id from item_rows where org_id = $1 and key = $2) and type = 'moved' and data ->> 'to' = 'done'", [DEFAULT_ORG, done, new Date(at)]);
    await db.query("update item_events set at = $3 where item_id = (select id from item_rows where org_id = $1 and key = $2) and (type <> 'moved' or data ->> 'to' <> 'done')", [DEFAULT_ORG, done, new Date(at - 4 * DAY)]);
  }

  // The operations team's tracker, read through a connector: its ticket OPS-12 is still open.
  const ws = (await db.query<{ id: string }>("select id from workspaces where org_id = $1 and slug = 'payments'", [DEFAULT_ORG]))[0]!.id;
  await db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config) values ('tracker1', $1, 'Operations tracker', 'youtrack', $2, 'tracker', 'tracker-client', $3)", [DEFAULT_ORG, ws, JSON.stringify({ url: 'https://tracker.example.com', token: 'TRACKER_TOKEN' })]);
  await db.query("insert into observed_items (source_id, key, data, observed) values ('tracker1', $1, $2, $3)", ['youtrack:OPS-12@ticket=OPS-12', JSON.stringify({ id: 'OPS-12', status: 'In progress' }), new Date().toISOString()]);
  await db.query("insert into source_runs (id, org_id, source_id, trigger, status, started_at, finished_at) values ('tracker-run-1', $1, 'tracker1', 'push', 'ok', now(), now() + interval '1 second')", [DEFAULT_ORG]);

  // What links to what, and who holds what.
  await act(
    ada,
    ...[p1, p2, p4, p8].map((part) => ({ item: part, link: { rel: 'part-of', target: outcome } })),
    ...[p1, p2, p5].map((toward) => ({ item: toward, link: { rel: 'toward', target: milestone } })),
    { item: p2, link: { rel: 'waits-on', target: p1 } },
    { item: p8, link: { rel: 'waits-on', target: p9 } },
    { item: p5, link: { rel: 'waits-on', target: 'ticket:tracker#OPS-12' } },
    { item: risk, link: { rel: 'threatens', target: milestone } },
    { item: p1, hold: bob.email },
    { item: saved, link: { rel: 'proof', target: outcome } },
    { item: saved, move: 'accepted', note: 'It serves the one-step outcome.' },
    { item: p7, delegate: true },
  );
  // Ada's sprint runs what is now, and her next plan holds what is next; the rest is in no plan, so it is later (VAN-3211).
  await plan(hub, ada, 'Sprint 1', [p1, p2, p4, p6, p8], true);
  await plan(hub, ada, 'Sprint 2', [p3, p5], false);
  // Ada pressed Shape this on PAY-7: it is handed to her agents with the chart note for its next run.
  const adaSelf: Principal = { userId: ada.userId, orgId: DEFAULT_ORG, subject: 'ada', teamIds: [], surface: 'api', via: 'token' };
  await note(hub.ctx, adaSelf, p7, CHART_NOTE, undefined, undefined, NEXT_ROUND);

  // Ada's agent runs the program in the background.
  const granted = await ada.call('vantage_write', {
    writes: [{ address: 'delegations', text: `---\nagent: ${await rig.agent(ada)}\nscope: payments\npolicy: [file, split, link, order, triage, risk, status, ask, delegate]\nquiet: 30\nends: ${day(120)}\n---\n\nRun the payments program.\n` }],
  });
  const n = /delegations\/(\d+)/.exec(granted)?.[1];
  if (!n) throw new Error(`the hub granted no delegation: ${granted.slice(0, 200)}`);

  // The agent read the program here, so everything below is what changed since it last looked.
  const agentId = await rig.agent(ada);
  await readSince(hub.ctx, { ...adaSelf, surface: 'mcp', agent: { id: agentId, label: 'vantage on node-1' } }, 'payments');

  // The week: two requests came in, PAY-6 was reported done, PAY-1's end moved out ten days, and PAY-5 has waited on its ticket for three weeks.
  const again = await file(eve, 'requests', item('Let shoppers save a cart for later', 'A shopper who is not ready to pay should be able to save the cart and finish another day.'));
  const gift = await file(cy, 'requests', item('Pay with a gift card', 'Let a shopper pay for all or part of an order with a gift card code at checkout.'));
  expectKey(again, 'PAY-15');
  expectKey(gift, 'PAY-16');
  await act(ada, { item: p6, move: 'reported', note: 'Shipped with the card form release.' });
  await ada.call('vantage_patch', { edits: [{ address: p1, old: `end: ${ends}`, new: `end: ${day(10)}` }] });
  await db.query("update item_events set at = $2 where item_id = (select id from item_rows where org_id = $1 and key = $3) and type = 'linked' and data ->> 'target' like 'ticket:%'", [DEFAULT_ORG, new Date(Date.now() - 21 * DAY), p5]);
  await reworkSource(hub.ctx, DEFAULT_ORG, 'tracker1');

  // The hub's own detectors raise what they find, one at a time so each insight's key is the one its case names.
  await keepForecast(db, DEFAULT_ORG);
  for (const detector of [milestoneLate, ticketHold, waitOrder]) await runDetectors(hub.ctx, DEFAULT_ORG, 'event', [detector]);
  return { lead, bob, cy, eve, runKind: `delegation:${n}` };
}
