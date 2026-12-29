/**
 * The shop the Sprout cases share: a team workspace `shop` that ada@example.com
 * authors, with its Orders diagram, and bob@example.com as an author beside her.
 */
import type { ListedTemplate } from '../shared-runtime.ts';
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
