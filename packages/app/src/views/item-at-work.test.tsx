/** An item an agent works leads with the run, not a Start by hand (VANW-2145). */
import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { LiveRun } from '../../../hub/src/tracking/run-shape.ts';
import { drawIn } from '../testing/frame.tsx';
import { fireEvent } from '@testing-library/react';
import { settle, wire, withWire } from '../testing/wire.ts';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { ItemView } from './item.tsx';
import { api, item } from './item-fixture.ts';

withDom();
withWire();

const acts: Acts = { act: () => undefined, create: () => undefined, say: () => undefined, refresh: async () => undefined };
const draw = (m: ItemModel) =>
  drawIn(
    <ActsContext.Provider value={acts}>
      <ItemView view={{ kind: 'item', item: m }} />
    </ActsContext.Provider>,
  ).container;

const LIVE: LiveRun = { run: 'r1', runtime: 'claude', agent: 'vantage on laptop-1', stage: null, lane: null, round: 1, trigger: 'claim', startedAt: '2026-12-15T20:00:00Z', step: 'Reading the item', status: 'started', steps: 1, outcome: null, retry: null, endedAt: null, acted: null };

/** A ready item its owner's agents work, that an order holds: the move to start it is not the reader's. */
const worked = (o: Partial<ItemModel> = {}): ItemModel =>
  item({
    cls: 'not-started',
    state: {
      text: 'Ready',
      yours: false,
      says: 'Ready since today. vantage on laptop-1 works on it now.',
      moves: [
        { to: 'building', label: 'Start, to Building', button: 'Start', note: 'none', way: 'on', byHand: true },
        { to: 'shaping', label: 'Reshape, to Shaping', button: 'Reshape', note: 'required', way: 'back' },
      ],
    },
    me: 'user@example.com',
    stops: 'user@example.com',
    agents: { runs: { api, rounds: [], total: 0, live: LIVE, author: true } },
    order: { key: 'SW-90', title: 'Build Cache the price list', url: '/w/shop/work/SW-90', self: false, says: 'Its items run on your machine.' },
    ...o,
  });

describe('an item agents work', () => {
  test('leads with the run and its order, with Stop, above the move card; the run is not drawn again below', () => {
    const c = draw(worked());
    const aw = c.querySelector('.aw')!;
    expect(aw.querySelector('.aw-top')!.textContent).toBe('An agent works it');
    expect(aw.textContent).toContain('vantage on laptop-1');
    expect(aw.querySelector('.aw-says a')!.getAttribute('href')).toBe('/w/shop/work/SW-90');
    expect([...aw.querySelectorAll('.aw-acts a, .aw-acts button')].map((b) => b.textContent)).toEqual(['Open the order', 'Stop the agent']);
    expect(aw.compareDocumentPosition(c.querySelector('.ic-move')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(c.querySelectorAll('.item-live')).toHaveLength(1);
    expect([...c.querySelectorAll('.it-moves button')].map((b) => b.textContent)).not.toContain('Stop the agent');
  });

  test('"Not your move" shows no primary button, and Start by hand is the last choice in the menu', () => {
    const c = draw(worked());
    expect(c.querySelector('.ic-whose')!.textContent).toBe('Not your move');
    expect(c.querySelector('.ic-move .btn.primary')).toBeNull();
    expect([...c.querySelectorAll('.it-moves > button')].map((b) => b.textContent)).toEqual(['Reshape']);
    const menu = [...c.querySelectorAll('.ic-menu [role=menuitem]')].map((b) => b.textContent);
    expect(menu[menu.length - 1]).toBe('Start by hand');
  });

  test('a move that is the reader\'s still leads with its primary button', () => {
    const c = draw(item());
    expect(c.querySelector('.ic-move .btn.primary')!.textContent).toBe('Submit');
  });

  test('what stops it sits in the one card in order, a record is decided in place, and one Start orders an initiative whole', async () => {
    const sent = wire();
    const card = { id: null, header: 'Your decision', text: 'Prices change twice a day. Should the shop cache the price list for an hour?', choices: [{ label: 'Yes, cache it', line: 'Pages load faster; a price can be an hour old.', pick: true as const, because: 'Speed matters more here.' }, { label: 'No', line: 'Every page reads live prices.' }], multi: false, api: '/api/v1/decisions/SHOP-2001/rule', kind: 'approval' as const };
    const blockers = { head: 'Waits on 2 things first', ready: false, go: true, untouched: true, span: 'an hour', steps: [{ id: 'r:SHOP-2001', html: 'Decide <a href="/w/shop/decisions/SHOP-2001">Prices are cached</a>. This work waits on it.', card }, { id: 'd:x', html: 'SW-6 starts on Friday.', wait: true as const }] };
    const run = { word: 'Not started' as const, tone: 'quiet' as const, done: 0, total: 3, left: '2h', shipped: [], earlier: 0, next: [{ key: 'SW-5', title: 'Show the prices' }], more: 2, waits: [], waitedBy: [], order: { orders: 'shop/orders', title: 'Cache the price list', goals: ['SW-5', 'SW-6', 'SW-7'] } };
    const idle = { runs: { api, rounds: [], total: 0, live: null, author: true as const } };
    const c = draw(worked({ blockers, run, builds: true, agents: idle }));
    const main = (e: Element): HTMLButtonElement => [...e.querySelectorAll<HTMLButtonElement>('.ic-move > .it-moves > button')].find((b) => b.textContent === 'Start')!;
    const box = c.querySelector('.ic-front > section.ic-move')!;
    expect(box.querySelector('.ic-ask')!.textContent).toBe('Waits on 2 things first.');
    expect([...box.querySelectorAll('.blk-n')].map((n) => n.textContent)).toEqual(['1', '2']);
    expect(main(c).disabled).toBe(false);
    expect(c.querySelector('.blk-go')).toBeNull();
    fireEvent.click([...box.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Yes, cache it'))!);
    fireEvent.submit(box.querySelector('form.iq-box')!);
    await settle();
    expect(sent.filter((x) => x.method === 'POST')[0]).toMatchObject({ url: '/api/v1/decisions/SHOP-2001/rule', body: { option: 'Yes, cache it' } });
    // Ready, the one Start says what it runs and starts it through the start answer: no second button orders it.
    const m = worked({ blockers: { ...blockers, head: 'Ready to start', ready: true, steps: [] }, run, builds: true, agents: idle });
    const go = { method: 'PUT', url: '/api/v1/items', body: { item: m.key, start: true } };
    const put = wire((url) => (url.endsWith('/moves') ? { start: { item: m.key, can: true, warnings: [], limits: { builders: { at: 0, of: 2 } }, go: { label: 'Start', call: go } } } : {}));
    const ready = draw(m);
    expect(ready.querySelector('.ic-move .blk-said')!.textContent).toBe('Start runs its 3 open parts one at a time, in the order below.');
    fireEvent.click(main(ready));
    await settle();
    expect(put.filter((x) => x.method === 'PUT')).toEqual([{ ...go }]);
  });

  test('Start is never locked by what the item waits on: it asks, and Start anyway starts it', async () => {
    const pick = { host: 'sandbox', template: 'builder', title: 'builder' };
    const start = { picks: [pick, { host: 'laptop-1', title: 'Your machine, laptop-1' }], default: pick };
    const blockers = { head: 'Waits on 1 thing first', ready: false, go: false, untouched: true, span: 'an hour', steps: [{ id: 'd:x', html: 'SW-6 starts on Friday.', wait: true as const }] };
    const m = item({ blockers, start });
    const anyway = { method: 'PUT', url: '/api/v1/items', body: { item: m.key, start: 'anyway' } };
    const answer = { item: m.key, can: true, warnings: [{ id: 'waits', why: 'It waits on SW-6 (Show the prices), which is not done, and no builder works it.', fixes: [{ label: 'Start anyway', call: anyway }] }], limits: { builders: { at: 0, of: 2 } }, go: { label: 'Start', call: anyway } };
    const sent = wire((url) => (url.endsWith('/moves') ? { start: answer } : {}));
    const waiting = draw(m);
    const main = (c: Element): HTMLButtonElement => [...c.querySelectorAll<HTMLButtonElement>('.ic-move > .it-moves > button')].find((b) => b.textContent === 'Start')!;
    expect(waiting.querySelector('.ic-move > .ic-time')!.textContent).toBe('You can start it now, or when it is done. Then an hour of agent time.');
    expect(main(waiting).disabled).toBe(false);
    fireEvent.click(main(waiting));
    await settle();
    expect(waiting.querySelector('.pr-pop .pr-w p')!.textContent).toBe(answer.warnings[0]!.why);
    expect(sent.some((x) => x.method !== 'GET')).toBe(false);
    fireEvent.click([...waiting.querySelectorAll<HTMLButtonElement>('.pr-pop button')].find((b) => b.textContent === 'Start anyway')!);
    await settle();
    expect(sent.filter((x) => x.method === 'PUT')).toEqual([{ ...anyway }]);
    // Work no builder takes has no start answer: the press runs it as a conversation, as before.
    const plain = wire();
    const ready = draw(item({ blockers: { ...blockers, head: 'Nothing stops it', ready: true, steps: [] }, start }));
    fireEvent.click(main(ready));
    await settle();
    expect(plain.filter((x) => x.method === 'POST')[0]).toMatchObject({ url: `${api}/start`, body: {} });
  });

  test('when the catalog did not answer, Start says so beside it and offers no default', () => {
    const says = 'The catalog did not answer for the agent templates: the catalog did not answer in time';
    const c = draw(item({ blockers: { head: 'Nothing stops it', ready: true, go: false, untouched: true, span: 'an hour', steps: [] }, start: { picks: [{ host: 'laptop-1', title: 'Your machine, laptop-1' }], says } }));
    const go = c.querySelector('.ic-move > .it-moves')!;
    expect(go.querySelector('.item-quiet')!.textContent).toBe(says);
    expect([...go.querySelectorAll('button')].filter((b) => b.textContent?.startsWith('Start on ') && !b.closest('details'))).toHaveLength(0);
  });

  test('an order nothing can start says so on its own page, with the fix', () => {
    const c = draw(
      item({
        state: { text: 'Working', yours: false, says: 'Working since today.', moves: [{ to: 'stopped', label: 'Stop, to Stopped', button: 'Stop', note: 'required', way: 'aside' }] },
        order: { key: 'SW-4', title: 'Cache the price list', url: '/w/shop/work/SW-4', self: true, says: 'Nothing can start its items.', stuck: { why: 'Nothing can start its items.', fixes: ['On the machine it should run on, run `vantage host on`.'] } },
      }),
    );
    const aw = c.querySelector('.aw.stuck')!;
    expect(aw.querySelector('.aw-top')!.textContent).toBe('Nobody can start it');
    expect(aw.querySelector('.aw-says')!.textContent).toBe('Nothing can start its items.');
    expect(aw.querySelector('.aw-fixes code')!.textContent).toBe('vantage host on');
    expect(aw.querySelector('.aw-acts')).toBeNull();
  });

  test('an order that can start leads nothing on its own page', () => {
    const c = draw(item({ order: { key: 'SW-4', title: 'Cache the price list', url: '/w/shop/work/SW-4', self: true, says: 'Agents work its items.' } }));
    expect(c.querySelector('.aw')).toBeNull();
  });
});
