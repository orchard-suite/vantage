import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { SpaceHead } from '../../../hub/src/web/space-head.ts';
import type { WorkView as WorkModel } from '../../../hub/src/web/work-page.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { WorkView } from './work.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { display, source } from './list/fixture.ts';

withDom();
withWire();

const head: SpaceHead = { slug: 'shop', name: 'Shop', kind: 'team', author: true, visiting: false, pills: [], copies: [], scopes: [] };

function work(o: Partial<WorkModel> = {}): WorkModel {
  const d = display();
  return {
    head: {
      title: 'Shop work',
      words: '4 items, board by state',
      label: 'Views of SW',
      tabs: [
        { label: 'Board', href: '/w/shop?tab=work&kind=SW&view=board', current: true, view: 'board' },
        { label: 'List', href: '/w/shop?tab=work&kind=SW&view=list', view: 'list' },
      ],
    },
    facts: [
      { text: '2 overdue', tone: 'bad', href: '/w/shop?tab=work&kind=SW&due=overdue', on: false },
      { text: '1 backlog', tone: '', href: '/w/shop?tab=work&kind=SW&fact=backlog', on: true },
    ],
    factWords: '2 overdue, 1 backlog',
    filter: {
      action: '/w/shop',
      keep: { tab: 'work', kind: 'SW', view: 'board' },
      query: '',
      tokens: [],
      hint: 'Add a filter: size:, holder:, state:',
      menus: [{ label: 'Any owner', items: [{ label: 'Any owner', href: '/w/shop?tab=work&kind=SW', checked: true }] }],
    },
    views: {
      built: [
        { text: 'Moving now', href: '/w/shop?tab=work&kind=SW&query=class%3A+in-progress', on: false, n: 3 },
        { text: 'Everything', href: '/w/shop?tab=work&kind=SW', on: true, n: 9 },
      ],
      saved: [{ text: 'Web work', href: '/w/shop?tab=work&kind=SW&query=saved%3A+web-work', on: false, shared: true }],
    },
    pop: { place: 'shop/SW', display: { ...d, source: 'builtin' }, sharedWords: 'board by state' },
    list: { source: source(), display: d },
    bulk: { states: [{ label: 'Doing', value: 'doing' }], labels: [{ label: 'Size', value: 'size' }], numeric: [], hand: { agent: 'agt_1', name: 'runner on box-1' } },
    ...o,
  };
}

function draw(m: WorkModel) {
  let refreshed = 0;
  const acts: Acts = { act: () => undefined, say: () => undefined, refresh: async () => void refreshed++ };
  const r = drawIn(
    <ActsContext.Provider value={acts}>
      <WorkView view={{ kind: 'work', head, work: m }} />
    </ActsContext.Provider>,
  );
  return { ...r, refreshed: () => refreshed };
}

describe('the Work tab', () => {

  test('a query sent from the bar keeps its chips, adds what was typed, and keeps the view', () => {
    const f = { ...work().filter, query: 'owner: me', tokens: [{ field: 'owner', value: 'me', text: 'owner: me', drop: '/w/shop?tab=work&kind=SW&view=board' }] };
    const { container } = draw(work({ filter: f }));
    expect(container.querySelector('.wq-chip')?.textContent).toBe('owner me');
    expect(container.querySelector('.wq-x')?.getAttribute('href')).toBe('/w/shop?tab=work&kind=SW&view=board');
    const form = container.querySelector('form[aria-label="Filter the items"]')!;
    fireEvent.change(form.querySelector('input[name=query]')!, { target: { value: 'label: size=L' } });
    fireEvent.submit(form);
    const at = new URL(location.href);
    expect(at.pathname).toBe('/w/shop');
    expect(Object.fromEntries(at.searchParams)).toEqual({ tab: 'work', kind: 'SW', view: 'board', query: 'owner: me label: size=L' });
  });

  test('picked rows raise the bar of acts on many, which sends one call per row and says what landed', async () => {
    const sent = wire();
    const { container, refreshed } = draw(work());
    const bar = container.querySelector('form.wb') as HTMLElement;
    expect(bar.hidden).toBe(true);
    fireEvent.click(container.querySelector('[data-key="SW-1"] .wb-pick')!);
    fireEvent.click(container.querySelector('[data-key="SW-3"] .wb-pick')!);
    expect(bar.hidden).toBe(false);
    expect(bar.querySelector('.wb-n')?.textContent).toBe('2 selected');
    // Hand to agents names the agent a delegation over the kind starts, and hands each row to it (VAN-5043).
    fireEvent.click([...bar.querySelectorAll('button')].find((b) => b.textContent === 'Hand to runner on box-1')!);
    await settle();
    expect(sent).toMatchObject([
      { url: '/api/v1/items', method: 'PUT', body: { item: 'SW-1', delegate: 'agt_1' } },
      { url: '/api/v1/items', method: 'PUT', body: { item: 'SW-3', delegate: 'agt_1' } },
    ]);
    expect(bar.querySelector('.wb-say')?.textContent).toBe('2 of 2 landed.');
    expect(bar.hidden).toBe(true);
    expect(refreshed()).toBe(1);
  });

});
