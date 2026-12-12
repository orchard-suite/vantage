import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DisplayOptions } from '../../../hub/src/web/list/display.ts';
import type { ListRow } from '../../../hub/src/web/list/model.ts';
import { drawIn } from '../testing/frame.tsx';
import { withWire } from '../testing/wire.ts';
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
    const [cuts, years] = [...c.querySelectorAll('.gpl-bar .seg')];
    expect([cuts!.getAttribute('aria-label'), years!.getAttribute('aria-label')]).toEqual(['Whose goals', 'Year']);
    expect([...cuts!.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current'), a.getAttribute('title')])).toEqual([
      ['Mine', '/goals', null, null],
      ['Checkout Team', '/goals?cut=checkout', 'page', 'Checkout Team, the team'],
      ['Shop', '/goals?cut=everyone', null, 'Shop, the organization'],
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
});
