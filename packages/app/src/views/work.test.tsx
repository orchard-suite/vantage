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
  test('wears its facts as chips, the views down the left with their counts, and the filter bar open', () => {
    const { container } = draw(work());
    expect([...container.querySelectorAll('.work-facts .chip')].map((c) => [c.textContent, c.getAttribute('aria-pressed')])).toEqual([
      ['2 overdue', null],
      ['1 backlog', 'true'],
    ]);
    expect(container.querySelector('.facts-sum')?.textContent).toBe('2 overdue, 1 backlog');
    expect((container.querySelector('#work-bar') as HTMLElement).hidden).toBe(false);
    expect((container.querySelector('#wq') as HTMLInputElement).placeholder).toBe('Add a filter: size:, holder:, state:');
    const views = [...container.querySelectorAll('.wk-views a')].map((a) => [a.textContent, a.getAttribute('aria-current')]);
    expect(views).toEqual([
      ['Moving now3', null],
      ['Everything9', 'page'],
      ['Web workshared', null],
    ]);
    expect(container.querySelector('.ls.ls-board')).not.toBeNull();
  });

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

  test('a click on a chip takes it back into the input to change it', () => {
    const f = { ...work().filter, query: 'owner: me', tokens: [{ field: 'owner', value: 'me', text: 'owner: me', drop: '/w/shop?tab=work&kind=SW' }] };
    const { container } = draw(work({ filter: f }));
    fireEvent.click(container.querySelector('.wq-t')!);
    expect(container.querySelector('.wq-chip')).toBeNull();
    expect((container.querySelector('#wq') as HTMLInputElement).value).toBe('owner: me');
  });

  test("the bar's error and Save view show only when the hub sends them, and Save view offers the space", () => {
    const plain = draw(work()).container;
    expect(plain.querySelector('.wq-err')).toBeNull();
    expect(plain.querySelector('.wk-meta')).toBeNull();
    plain.remove();
    const { container } = draw(work({ filter: { ...work().filter, query: 'colour: red', error: 'colour is not a field a query names' }, views: { ...work().views, save: { query: 'colour: red', space: { slug: 'shop', name: 'Shop' } } } }));
    expect(container.querySelector('.wq-err')?.textContent).toBe('colour is not a field a query names');
    const open = [...container.querySelectorAll('.wk-meta button')].find((b) => b.textContent === 'Save view')!;
    fireEvent.click(open);
    expect([...container.querySelectorAll('.wk-save option')].map((o) => o.textContent)).toEqual(['Just me', 'Share with Shop']);
  });

  test('Save view shares the query with the space and opens it', async () => {
    const calls = wire();
    const { container } = draw(work({ views: { ...work().views, save: { query: 'label: size=L', space: { slug: 'shop', name: 'Shop' } } } }));
    fireEvent.click([...container.querySelectorAll('.wk-meta button')].find((b) => b.textContent === 'Save view')!);
    const form = container.querySelector('form.wk-save')!;
    fireEvent.change(form.querySelector('input[name=name]')!, { target: { value: 'Big ones' } });
    fireEvent.change(form.querySelector('select[name=share]')!, { target: { value: 'space' } });
    fireEvent.submit(form);
    await settle();
    const call = calls.find((c) => c.url.includes('/api/v1/queries/'));
    expect(call?.url).toBe('/api/v1/queries/big-ones');
    expect(call?.body).toEqual({ name: 'Big ones', query: 'label: size=L', space: 'shop' });
  });

  test("the Display popover fixes a board's columns to the lifecycle, and offers Set default only to an author", () => {
    const { container } = draw(work());
    const pop = container.querySelector('.disp')!;
    expect(pop.textContent).toContain('The lifecycle');
    expect(pop.querySelector('[aria-label="Grouping"]')).toBeNull();
    expect([...pop.querySelectorAll('.pf .btn')].map((b) => b.textContent)).toEqual(['Reset to default']);
    expect((pop.querySelector('.pf .btn') as HTMLButtonElement).disabled).toBe(true);
    container.remove();
    const author = draw(work({ pop: { ...work().pop!, sharedApi: '/api/v1/workspaces/shop/displays/SW' } })).container;
    expect([...author.querySelectorAll('.pf .btn')].map((b) => b.textContent)).toEqual(['Reset to default', 'Set default for everyone']);
  });

  test("a property toggled in the popover is kept as the reader's own at this place, and the page reads again", async () => {
    const sent = wire((url) => (url === '/api/v1/me/prefs' ? { prefs: { 'display.board': { 'shop/BCN': { group: 'state' } } } } : {}));
    const { container, refreshed } = draw(work());
    fireEvent.click([...container.querySelectorAll('.disp .props .chip')].find((c) => c.textContent === 'Owner')!);
    await settle();
    await settle();
    const put = sent.find((s) => s.method === 'PUT');
    expect(put?.body).toEqual({ 'display.board': { 'shop/BCN': { group: 'state' }, 'shop/SW': { group: 'state', lanes: 'none', order: 'rank', props: ['l-size'], density: 'comfortable' } } });
    expect(refreshed()).toBe(1);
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

  test('where no delegation covers the kind, the bar offers no hand-over: nobody would start', () => {
    const { states, labels, numeric } = work().bulk!;
    const { container } = draw(work({ bulk: { states, labels, numeric } }));
    fireEvent.click(container.querySelector('[data-key="SW-1"] .wb-pick')!);
    expect([...container.querySelectorAll('form.wb button')].some((b) => b.textContent?.startsWith('Hand to'))).toBe(false);
  });

  test("a board wears its shared views: the open one, Mine, and an author's save and remove", () => {
    const { container } = draw(
      work({
        board: {
          label: 'View: Large work',
          views: [
            { label: 'Whole board', href: '/w/shop?tab=work&kind=SW&bv=all' },
            { label: 'Large work', href: '/w/shop?tab=work&kind=SW&bv=large' },
          ],
          mine: { href: '/w/shop?tab=work&kind=SW&bv=large&mine=1', on: false },
          said: 'Shared by everyone here. Made by user@example.com.',
          save: { api: '/api/v1/workspaces/shop/boards/SW', now: { props: [], order: 'rank' } },
          remove: { url: '/api/v1/workspaces/shop/boards/SW/views/large', name: 'Large work' },
        },
      }),
    );
    const bar = container.querySelector('.bv-bar')!;
    expect(bar.querySelector('.selbtn, button')?.textContent).toContain('View: Large work');
    expect(bar.querySelector('a.chip')?.getAttribute('aria-pressed')).toBe('false');
    expect(bar.querySelector('.bv-said')?.textContent).toContain('Made by user@example.com');
    expect([...bar.querySelectorAll('button.btn')].map((b) => b.textContent)).toEqual(['Save as a view', 'Remove view']);
  });

  test('a space with no work list points at the templates; the Lineup with no order says who sets one', () => {
    const none = draw(work({ none: { href: '/w/shop/new?template=work' } })).container;
    expect(none.querySelector('.none-here a')?.getAttribute('href')).toBe('/w/shop/new?template=work');
    expect(none.querySelector('.ls')).toBeNull();
    none.remove();
    const { container } = draw(work({ lineup: { dept: 'Platform' } }));
    expect(container.querySelector('.none-here')?.textContent).toBe('No order set for Platform. An admin can set one.');
    expect(container.querySelector('.disp')).toBeNull();
  });
});
