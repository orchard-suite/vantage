/** An item's page model for the app's tests, from the fixture world; `o` changes any part. */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { oneCard, type ItemFacts } from '../../../hub/src/web/item-acts.ts';

export const api = '/api/v1/items/SW-4';

export function item(o: Partial<ItemFacts> = {}): ItemModel {
  const facts: ItemFacts = {
    key: 'SW-4',
    title: 'Cache the price list',
    cls: 'in-progress',
    api,
    href: '/w/shop/work/SW-4',
    kind: 'Shop work',
    filed: 'yesterday',
    since: 'today',
    folds: {},
    when: { label: 'Due', text: 'Dec 1' },
    tags: { held: [], options: [], edit: false },
    flow: { href: '/w/shop/flow/SW', text: 'How Shop work flows' },
    partOf: { above: [{ key: 'SW-1', url: '/w/shop/work/SW-1', title: 'Checkout', state: { text: 'Doing', cls: 'in-progress' } }], parent: { key: 'SW-2', url: '/w/shop/work/SW-2', title: 'Prices', state: { text: 'Triage', cls: 'not-started' }, parts: { done: 1, total: 3 } } },
    state: {
      text: 'Doing',
      yours: true,
      says: 'Doing since today. Nobody works on it now.',
      moves: [
        { to: 'review', label: 'Submit, to Review', button: 'Submit', note: 'none', way: 'on' },
        { to: 'dropped', label: 'Drop, to Dropped', button: 'Drop', note: 'required', way: 'aside' },
      ],
    },
    track: [
      { text: 'Open', at: 'past' },
      { text: 'Doing', at: 'now' },
      { text: 'Review', at: 'next' },
    ],
    owner: 'user@example.com',
    holders: [],
    size: 'M',
    choices: [],
    days: { edit: true },
    author: true,
    held: false,
    watching: false,
    move: { open: [] },
    reader: 'u1',
    files: [],
    notes: { port: 'item', api: '/api/v1/items/HW-1', rows: [] },
    side: {
      who: [{ label: 'Owner', value: { kind: 'people', who: ['user@example.com'], also: ['Working on it'] } }],
      plan: [
        { label: 'State', value: { kind: 'state', cls: 'in-progress', text: 'Doing', since: 'Today' } },
        { label: 'Due', value: { kind: 'text', text: '2026-12-01, overdue', bad: 'Overdue' } },
      ],
      whence: [{ label: 'Their ID', value: { kind: 'code', text: 'ABC-9' } }],
    },
    ...o,
  };
  // The card is the hub's one answer for these facts, as a page gets it.
  return { ...facts, card: oneCard(facts) };
}
