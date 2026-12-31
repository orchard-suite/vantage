/**
 * The shop the Sprout cases share: a team workspace `shop` that ada@example.com
 * authors, with its Orders diagram, and bob@example.com as an author beside her.
 */
import type { ListedTemplate } from '../shared-runtime.ts';
import { replaceScopes } from '../../scopes/repo.ts';
import { keptHelp } from '../../tracking/help-pages.ts';
import type { CaseHub, Caller } from './case.ts';

export const ORDERS = `title: Orders
nodes:
  - name: Shoppers
    type: users
  - name: Orders API
    type: api
    description: Takes orders and prices them
  - name: Orders DB
    type: database
relations:
  - { from: shoppers, to: orders-api, label: buys }
  - { from: orders-api, to: orders-db, label: writes }
views:
  - id: context
    title: Context
    question: Who talks to whom?
`;

/** Makes the shop, and answers bob. */
export async function shop(hub: CaseHub, ada: Caller): Promise<Caller> {
  const bob = await hub.as('bob');
  await ada.call('vantage_workspaces', { action: 'create', name: 'Shop', slug: 'shop' });
  await ada.call('vantage_workspaces', { action: 'members', slug: 'shop', members: [{ who: bob.email, role: 'author' }] });
  await ada.call('vantage_write', { writes: [{ address: 'shop/orders', text: ORDERS }], message: 'The orders flow' });
  return bob;
}

/** Writes a day's journal page for a person. */
export async function journal(who: Caller, date: string, page: string): Promise<void> {
  const read = await who.call('read_journal', { date });
  const revision = /revision[:\s]+([\w-]+)/i.exec(read)?.[1] ?? 'new';
  await who.call('write_journal', { date, revision, page });
}

/** The agents a person of the shop may hand work to from a chat, each named by what it makes. */
export const WORK_AGENTS: readonly ListedTemplate[] = [
  { key: 'app-builder', title: 'Build a small app' },
  { key: 'brief-writer', title: 'Write a brief' },
];

const HELP_PAGES = {
  'till': '# A card reader says offline\n\nHold the power button of the card reader for ten seconds, then wait for two beeps. It finds the network again by itself. Take cash while you wait.\n',
  'rota': '# Swap a shift\n\nOpen the rota, press your shift, and press Offer. Whoever takes it is asked, and the rota changes by itself.\n',
};

/** The desk the stores ask: a space `store-help` of bob's that ada may ask and does not open, with two help pages and one open request of cy's. Every request there names its store, and the organization's tree says what the desk looks after. */
export async function desk(hub: CaseHub, ada: Caller): Promise<Caller> {
  const bob = await shop(hub, ada);
  const cy = await hub.as('cy');
  await bob.call('vantage_workspaces', { action: 'create', name: 'Store help', slug: 'store-help' });
  await bob.call('vantage_workspaces', { action: 'members', slug: 'store-help', members: [ada, cy].map((x) => ({ who: x.email, role: 'filer' })) });
  await bob.call('vantage_write', {
    writes: [
      {
        address: 'store-help/requests',
        text: `title: Store requests
kind:
  prefix: HELP
  name: Store requests
  base: request
  labels:
    - { name: store, type: choice, title: Store, choices: [north, south, harbor], required: true, hint: The store it is about. }
  types:
    - { name: question, title: A question, nature: question, asks: [store], hint: You want an answer. }
    - { name: repair, title: Something is broken, nature: problem, asks: [store], hint: Something in a store needs a fix. }
    - { name: change, title: Something new, nature: change, asks: [store], open: true, hint: You want something new or another way of working. }
views: []
`,
      },
      {
        address: 'store-help/help',
        text: `title: Help for stores
views:
  - { id: till, kind: doc, title: A card reader says offline, line: How to bring a card reader back., file: pages/till.md }
  - { id: rota, kind: doc, title: Swap a shift, line: How to give a shift to someone else., file: pages/rota.md }
`,
      },
      ...Object.entries(HELP_PAGES).map(([name, text]) => ({ address: `store-help/help/pages/${name}.md`, text })),
    ],
    message: 'What the stores may ask, and the help they read first',
  });
  const ws = (await hub.ctx.db.query<{ id: string; slug: string; org_id: string }>("select id, slug, org_id from workspaces where slug = 'store-help'"))[0]!;
  await hub.ctx.db.query("update workspaces set settings = settings || jsonb_build_object('help', $2::text) where id = $1", [ws.id, await keptHelp(hub.ctx.db, ws, 'help')]);
  // What the desk looks after, in the words people ask in: the read that says where a request goes finds it by them.
  await replaceScopes(hub.ctx.db, ws.org_id, 'hub', [{ id: 'acme', name: 'Acme', kind: 'organization', facets: [], profile: {}, topics: { 'store-upkeep': { workspace: 'store-help', applies: 'When something in a store breaks, such as a freezer, a till, or a card reader, or when a store counts its stock.' } } }]);
  await cy.call('vantage_write', { writes: [{ address: 'store-help/requests', text: '---\ntitle: Print the stock count sheet in Spanish\nlabels: { type: change, store: south }\n---\n\nHalf of the count team reads Spanish best, and they miss lines on the English sheet.\n' }] });
  return bob;
}
