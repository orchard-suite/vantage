import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { SpaceHead } from '../../../hub/src/web/space-head.ts';
import type { WorkView as WorkModel } from '../../../hub/src/web/work-page.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { WorkView } from './work.tsx';
import { display, source } from './list/fixture.ts';

withDom();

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
      menus: [{ label: 'Any owner', items: [{ label: 'Any owner', href: '/w/shop?tab=work&kind=SW', checked: true }] }],
      saved: [{ label: 'Web work', href: '/w/shop?tab=work&kind=SW&query=saved%3A+web-work' }],
      folded: true,
    },
    narrowed: 1,
    pop: { place: 'shop/SW', display: { ...d, source: 'builtin' }, sharedWords: 'board by state' },
    list: { source: source(), display: d },
    bulk: { states: [{ label: 'Doing', value: 'doing' }], labels: [{ label: 'Size', value: 'size' }], numeric: [] },
    ...o,
  };
}

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
  history.replaceState(null, '', '/');
});

type Sent = { url: string; method: string; body: unknown };
function wire(body: (url: string) => unknown = () => ({})): Sent[] {
  const sent: Sent[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: String(init.method ?? 'GET'), body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(body(url)), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return sent;
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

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
  test('wears its facts as chips, the pressed one marked, and the filter folded until Filter opens it', () => {
    const { container } = draw(work());
    expect([...container.querySelectorAll('.work-facts .chip')].map((c) => [c.textContent, c.getAttribute('aria-pressed')])).toEqual([
      ['2 overdue', null],
      ['1 backlog', 'true'],
    ]);
    expect(container.querySelector('.facts-sum')?.textContent).toBe('2 overdue, 1 backlog');
    const bar = container.querySelector('#work-bar') as HTMLElement;
    expect(bar.hidden).toBe(true);
    const filter = container.querySelector('[aria-controls="work-bar"]')!;
    expect(filter.querySelector('.n')?.textContent).toBe('1');
    fireEvent.click(filter);
    expect(bar.hidden).toBe(false);
    expect(container.querySelector('.ls.ls-board')).not.toBeNull();
  });

  test('a query sent from the bar moves to the address that narrows by it, keeping the view', () => {
    const { container } = draw(work({ filter: { ...work().filter, folded: false } }));
    const form = container.querySelector('form[aria-label="Filter the items"]')!;
    fireEvent.change(form.querySelector('input[name=query]')!, { target: { value: 'owner: me' } });
    fireEvent.submit(form);
    const at = new URL(location.href);
    expect(at.pathname).toBe('/w/shop');
    expect(Object.fromEntries(at.searchParams)).toEqual({ tab: 'work', kind: 'SW', view: 'board', query: 'owner: me' });
  });

  test("the bar's error and its save form show only when the hub sends them", () => {
    const plain = draw(work({ filter: { ...work().filter, folded: false } })).container;
    expect(plain.querySelector('.wq-err')).toBeNull();
    expect(plain.querySelector('.wq-save')).toBeNull();
    plain.remove();
    const { container } = draw(work({ filter: { ...work().filter, folded: false, query: 'colour: red', save: 'colour: red', error: 'colour is not a field a query names' } }));
    expect(container.querySelector('.wq-err')?.textContent).toBe('colour is not a field a query names');
    expect(container.querySelector('.wq-save')).not.toBeNull();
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
    fireEvent.click([...bar.querySelectorAll('button')].find((b) => b.textContent === 'Delegate to agents')!);
    await settle();
    expect(sent).toMatchObject([
      { url: '/api/v1/items', method: 'PUT', body: { item: 'SW-1', delegate: true } },
      { url: '/api/v1/items', method: 'PUT', body: { item: 'SW-3', delegate: true } },
    ]);
    expect(bar.querySelector('.wb-say')?.textContent).toBe('2 of 2 landed.');
    expect(bar.hidden).toBe(true);
    expect(refreshed()).toBe(1);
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
