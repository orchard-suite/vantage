import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DisplayOptions } from '../../../hub/src/web/list/display.ts';
import type { ListRow } from '../../../hub/src/web/list/model.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { GoalsPlaceView } from './goals-place.tsx';

withDom();
withWire();

type Place = ViewOf<'goals-place'>;

const OPTIONS: DisplayOptions = {
  views: ['tree', 'table'],
  groups: [{ id: 'none', text: 'None' }],
  orders: [{ id: 'weight', text: 'Heaviest first' }],
  props: [
    { id: 'shape', text: 'Shape' },
    { id: 'progress', text: 'Progress' },
  ],
  columns: 'none',
  fallback: { view: 'tree', base: { group: 'none', order: 'weight', props: ['shape', 'progress'], density: 'comfortable' } },
};

const row = (key: string, title: string, word: string, o: Partial<ListRow> = {}): ListRow => ({
  key,
  title,
  href: `/w/checkout-team/work/${key}`,
  cls: 'in-progress',
  line: 'Active, 50%',
  cells: { shape: { kind: 'text', text: word }, progress: { kind: 'progress', parts: { attributed: 0.4, attested: 0.1 }, label: key, pace: { at: 0.75, behind: true } } },
  groups: { line: '' },
  ...o,
});

const ROWS: readonly ListRow[] = [
  row('PAY-1', 'Cut cloud spend', 'Objective', { quiet: true, closed: true }),
  row('TEAM-1', 'Lead the migration', 'Key result', { parent: 'PAY-1' }),
  row('TEAM-3', 'Tidy the runbooks', 'Goal', { groups: { line: 'apart' } }),
];

function place(o: Partial<Place> = {}): Place {
  const display = { view: 'tree' as const, group: 'none', lanes: 'none', order: 'weight', props: ['shape', 'progress'], density: 'comfortable' as const, source: 'shared' as const };
  return {
    kind: 'goals-place',
    year: 2027,
    years: [
      { year: 2026, href: '/goals?cut=checkout&year=2026', on: false },
      { year: 2027, href: '/goals?cut=checkout', on: true },
    ],
    cuts: [
      { id: 'mine', text: 'Mine', href: '/goals', on: false },
      { id: 'checkout', text: 'Checkout Team', href: '/goals?cut=checkout', on: true, level: 'team' },
      { id: 'everyone', text: 'Shop', href: '/goals?cut=everyone', on: false, level: 'organization' },
    ],
    words: '2 goals for 2027, in Checkout Team',
    tabs: {
      label: 'Views of the goals',
      tabs: [
        { label: 'Tree', href: '/goals?cut=checkout&view=tree', icon: 'tree', current: true, view: 'tree' },
        { label: 'Table', href: '/goals?cut=checkout&view=table', icon: 'table', view: 'table' },
      ],
    },
    filter: { action: '/goals', keep: { cut: 'checkout' }, query: '', tokens: [], hint: 'Add a filter: owner:, state:, label:', menus: [] },
    views: { built: [{ text: 'All goals', href: '/goals?cut=checkout', on: true }], saved: [{ text: 'Behind', href: '/goals?cut=checkout&query=saved%3A+behind', on: false }] },
    pop: { place: 'goals', display, sharedWords: 'Tree' },
    list: {
      source: {
        label: 'Views of the goals',
        rows: ROWS,
        total: 2,
        props: OPTIONS.props,
        groupings: [{ id: 'line', text: 'Line', groups: [{ id: '', text: 'Lines of goals' }, { id: 'apart', text: 'Part of nothing', note: 'No goal above them and none under them.', count: 1 }] }],
        options: OPTIONS,
        author: false,
        pick: false,
        ranked: false,
        tree: { group: 'line', fit: true },
        empty: { html: 'Checkout Team has no goal for 2027 that you may see.' },
      },
      display,
    },
    ...o,
  };
}

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

describe('the Goals place', () => {
  test('heads the page with the switch and the year, the one in force marked, each scope by its own name', () => {
    const c = drawIn(<GoalsPlaceView view={place()} />).container;
    expect(c.querySelector('h1')?.textContent).toBe('Goals');
    const years = c.querySelector('.gpl-bar .seg');
    expect([c.querySelector('.gpl-bar .pk [role=menu]')?.getAttribute('aria-label'), years!.getAttribute('aria-label')]).toEqual(['Whose goals', 'Year']);
    expect(c.querySelector('.gpl-bar .pk .lbl')?.textContent).toBe('Checkout Team');
    expect([...c.querySelectorAll('.gpl-bar .pk [role=menuitemradio]')].map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-checked')])).toEqual([
      ['Mine', '/goals', 'false'],
      ['Checkout Team', '/goals?cut=checkout', 'true'],
      ['Shop', '/goals?cut=everyone', 'false'],
    ]);
    expect([...years!.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([['2026', null], ['2027', 'page']]);
    expect(c.textContent).toContain('2 goals for 2027, in Checkout Team');
    expect(c.textContent).toContain('Behind');
  });

  test('nests each goal under the goal it is part of, and sets a goal that is part of nothing under its own head', () => {
    const c = drawIn(<GoalsPlaceView view={place()} />).container;
    const rows = [...c.querySelectorAll('[role=treegrid] [role=row]')].slice(1);
    expect(rows.map((r) => r.getAttribute('data-key') ?? r.textContent)).toEqual(['PAY-1', 'TEAM-1', 'Part of nothing1No goal above them and none under them.', 'TEAM-3']);
    expect([rows[0]!.getAttribute('data-depth'), rows[1]!.getAttribute('data-depth'), rows[3]!.getAttribute('data-depth')]).toEqual(['0', '1', '0']);
    expect(c.querySelector('.tr-group [role=rowheader] b')?.textContent).toBe('Part of nothing');
    // The tree is held to its width, so a long title wraps.
    expect(c.querySelector('.ls-tree')?.classList.contains('fit')).toBe(true);
    expect(texts(c, '[data-key="TEAM-1"] [role=cell]').slice(1, 2)).toEqual(['Key result']);
    // Each goal's bar is the one its own page draws, with its pace.
    expect(c.querySelector('[data-key="TEAM-1"] .gl-bar')?.getAttribute('aria-label')).toContain('TEAM-1: 50%, 40% attributed, 10% attested');
  });

  test('a goal above the cut that the reader may not open is a row that opens nothing', () => {
    const c = drawIn(<GoalsPlaceView view={place()} />).container;
    const shut = c.querySelector('[data-key="PAY-1"]')!;
    expect([shut.hasAttribute('data-peek'), shut.hasAttribute('tabindex'), shut.querySelector('a.key'), shut.querySelector('span.key')?.textContent, shut.className.includes('quiet')]).toEqual([false, false, null, 'PAY-1', true]);
    const open = c.querySelector('[data-key="TEAM-1"]')!;
    expect([open.getAttribute('data-peek'), open.querySelector('a.key')?.getAttribute('href')]).toEqual(['/w/checkout-team/work/TEAM-1', '/w/checkout-team/work/TEAM-1']);
  });

  test('a filter in force can be saved as a view, and a cut with no goal says so', () => {
    const none = place({ views: { built: [], saved: [], save: { query: 'base: goal owner: me' } }, list: { ...place().list, source: { ...place().list.source, rows: [], total: 0 } } });
    const c = drawIn(<GoalsPlaceView view={none} />).container;
    expect(c.textContent).toContain('Save view');
    expect(c.textContent).toContain('Checkout Team has no goal for 2027 that you may see.');
  });

  const PICTURE = {
    label: '2 goals for 2027, in Checkout Team, as a tree',
    svg: '/api/v1/goals/picture?cut=checkout&year=2027',
    png: '/api/v1/goals/picture?cut=checkout&year=2027&format=png',
    deck: { at: '/api/v1/goals/deck', body: { cut: 'checkout', year: 2027 } },
    empty: false,
  };
  const DRAWN = '<svg width="300" height="200"><a href="/w/checkout-team/work/TEAM-1" target="_top"><text>Lead the migration</text></a></svg>';

  test('the picture lens reads the tree at the width it has, in the theme worn, and offers it as a PNG and a deck slide', async () => {
    // The picture is read as an SVG, never JSON, so this test answers the hub itself.
    const sent: { url: string; method: string; body: unknown }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      sent.push({ url, method: String(init.method ?? 'GET'), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
      return url.startsWith('/api/v1/goals/deck') ? new Response(JSON.stringify({ url: '/w/bob/goals#goals-checkout-2027' }), { headers: { 'content-type': 'application/json' } }) : new Response(DRAWN, { headers: { 'content-type': 'image/svg+xml' } });
    }) as typeof fetch;
    const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 412 });
    document.documentElement.setAttribute('data-theme', 'dark');
    try {
      const c = drawIn(<GoalsPlaceView view={place({ picture: PICTURE })} />).container;
      await settle();
      // No table and no Display: the picture is the lens.
      expect([c.querySelector('[role=treegrid]'), c.textContent?.includes('Display')]).toEqual([null, false]);
      const tree = c.querySelector('.gpl-tree')!;
      expect([tree.getAttribute('role'), tree.getAttribute('aria-label'), tree.querySelector('text')?.textContent]).toEqual(['img', PICTURE.label, 'Lead the migration']);
      expect(sent[0]!.url).toBe('/api/v1/goals/picture?cut=checkout&year=2027&width=412&theme=dark&ground=none');
      const png = c.querySelector<HTMLAnchorElement>('.gpl-out a')!;
      expect([png.textContent, png.getAttribute('href'), png.hasAttribute('download')]).toEqual(['PNG', '/api/v1/goals/picture?cut=checkout&year=2027&format=png&theme=dark', true]);
      // A goal in the picture opens in place.
      act(() => void tree.querySelector('text')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })));
      expect(location.pathname).toBe('/w/checkout-team/work/TEAM-1');
      const deck = [...c.querySelectorAll('.gpl-out button')].find((b) => b.textContent === 'Deck slide')!;
      act(() => void deck.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await settle();
      expect(sent.at(-1)).toEqual({ url: '/api/v1/goals/deck', method: 'POST', body: { cut: 'checkout', year: 2027 } });
      expect(`${location.pathname}${location.hash}`).toBe('/w/bob/goals#goals-checkout-2027');
    } finally {
      if (real) Object.defineProperty(HTMLElement.prototype, 'clientWidth', real);
      document.documentElement.removeAttribute('data-theme');
    }
  });

  test('a cut with no goal draws no picture and says so', () => {
    const sent = wire();
    const c = drawIn(<GoalsPlaceView view={place({ picture: { ...PICTURE, empty: true } })} />).container;
    expect([c.querySelector('.gpl-tree'), c.textContent?.includes('Checkout Team has no goal for 2027 that you may see.'), sent.length]).toEqual([null, true, 0]);
  });

  const cell = (mark: 'ahead' | 'pace' | 'behind' | undefined, text: string, title: string) => ({ ...(mark ? { mark } : {}), text, title });
  const empty = (name: string, m: string) => cell(undefined, '', `${name}, ${m}: no goal ran`);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
  const HEAT = {
    months: MONTHS,
    label: 'Goals for 2027 by area and month: 2 areas, 1 month behind pace',
    rows: [
      { scope: 'payments', name: 'Payments', depth: 0, href: '/goals?cut=checkout&view=table&query=scope%3A+payments', cells: [cell('ahead', '30%', 'Payments, Jan: 1 goal at 30% against a pace of 8%, ahead of pace'), ...MONTHS.slice(1).map((m) => empty('Payments', m))] },
      { scope: '', name: 'No area', depth: 0, cells: [cell('behind', '0%', 'No area, Jan: 1 goal at 0% against a pace of 30%, behind pace; 1 behind'), ...MONTHS.slice(1).map((m) => empty('No area', m))] },
    ],
  };

  test('the heat map is a row per area and a column per month, each cell its mark in color and in words, opening that area goals', () => {
    const c = drawIn(<GoalsPlaceView view={place({ heat: HEAT })} />).container;
    expect([c.querySelector('[role=treegrid]'), c.textContent?.includes('Display')]).toEqual([null, false]);
    const table = c.querySelector('.gpl-heat table')!;
    expect([table.getAttribute('aria-label'), texts(table, 'thead th')]).toEqual([HEAT.label, ['Area', ...MONTHS]]);
    const [pay, none] = [...table.querySelectorAll('tbody tr')];
    expect([pay!.querySelector('th a')?.getAttribute('href'), none!.querySelector('th a'), none!.querySelector('th')?.textContent]).toEqual([HEAT.rows[0]!.href, null, 'No area']);
    const jan = pay!.querySelector('td')!;
    expect([jan.getAttribute('data-mark'), jan.querySelector('a')?.getAttribute('href'), jan.querySelector('a')?.getAttribute('aria-label'), jan.textContent]).toEqual(['ahead', HEAT.rows[0]!.href, HEAT.rows[0]!.cells[0]!.title, '30%']);
    // A row with no area to open still says its cell in words, and a month with no goal is blank.
    expect([none!.querySelector('td')?.getAttribute('data-mark'), none!.querySelector('td a'), none!.querySelectorAll('td')[1]!.hasAttribute('data-mark')]).toEqual(['behind', null, false]);
  });

  test('a heat map with no area draws the empty words', () => {
    const c = drawIn(<GoalsPlaceView view={place({ heat: { ...HEAT, rows: [] } })} />).container;
    expect([c.querySelector('.gpl-heat'), c.textContent?.includes('Checkout Team has no goal for 2027 that you may see.')]).toEqual([null, true]);
  });
});
