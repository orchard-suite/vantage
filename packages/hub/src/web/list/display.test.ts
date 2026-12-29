/** The list engine's display: it settles from its layers, its words say what it shows, and each cell of a row has a grid column of its own name. */
import { describe, expect, test } from 'bun:test';
import { LIST_CSS } from './look.ts';
import { displayWords, resolveDisplay, type Display, type DisplayOptions } from './display.ts';
import { ROW_CELLS } from './model.ts';

const options: DisplayOptions = {
  views: ['list', 'board', 'ranked', 'table', 'tree', 'timeline'],
  groups: [{ id: 'state', text: 'State' }, { id: 'owner', text: 'Owner' }, { id: 'none', text: 'None' }],
  orders: [{ id: 'rank', text: 'By hand' }, { id: 'updated', text: 'Updated' }],
  props: [{ id: 'size', text: 'Size' }, { id: 'owner', text: 'Owner' }],
  columns: 'state',
  fallback: { view: 'board', base: { group: 'state', order: 'rank', props: ['size'], density: 'comfortable' }, views: { table: { props: ['size', 'owner'] } } },
};

const shown = (d: Partial<Display>): Display => ({ view: 'list', group: 'state', lanes: 'none', order: 'rank', props: ['size'], density: 'comfortable', ...d });

describe('list rows', () => {
  // A row once laid its key, title, and pills into another list's columns, so the title took the key's 76px and each row grew hundreds of pixels tall.
  test('every cell sits in the grid column of its own name, and the title takes the flexible track', () => {
    const template = /\.ls-list\{display:grid;grid-template-columns:([^;}]+)/.exec(LIST_CSS)?.[1] ?? '';
    expect(template).toContain('[title] minmax(min(100%,280px),1fr)');
    for (const name of ROW_CELLS) {
      expect(template).toContain(`[${name}]`);
      expect(LIST_CSS).toMatch(new RegExp(`\\.ls-${name}\\{grid-column:${name}[;}]`));
    }
  });
});

describe('display', () => {
  test('the address wins, then the reader, then the space, then the built-in default', () => {
    expect(resolveDisplay(options, {})).toMatchObject({ view: 'board', group: 'state', source: 'builtin' });
    const shared = { view: 'list' as const, views: { list: { group: 'owner' } } };
    expect(resolveDisplay(options, { shared })).toMatchObject({ view: 'list', group: 'owner', source: 'shared' });
    const mine = { view: 'table' as const, views: { table: { density: 'compact' as const } } };
    expect(resolveDisplay(options, { shared, mine })).toMatchObject({ view: 'table', props: ['size', 'owner'], density: 'compact', source: 'mine' });
    expect(resolveDisplay(options, { view: 'list', shared, mine })).toMatchObject({ view: 'list', group: 'owner' });
  });

  test('a choice the list cannot make falls to the next layer, and swimlanes never group by the columns', () => {
    expect(resolveDisplay(options, { view: 'gantt', mine: { views: { board: { group: 'colour', props: ['nothing'] } } } })).toMatchObject({ view: 'board', group: 'state', props: ['size'] });
    expect(resolveDisplay(options, { mine: { views: { board: { lanes: 'owner' } } } })).toMatchObject({ group: 'state', lanes: 'owner' });
    expect(resolveDisplay(options, { mine: { views: { board: { lanes: 'state' } } } })).toMatchObject({ lanes: 'none' });
  });

  test('its words say what each view shows', () => {
    expect(displayWords(options, shown({ view: 'board', lanes: 'owner' }))).toBe('board by state, lanes by owner');
    expect(displayWords(options, shown({ group: 'none' }))).toBe('one list');
    expect(displayWords(options, shown({ view: 'table', order: 'updated' }))).toBe('sorted by updated');
    expect(displayWords(options, shown({ view: 'timeline' }))).toBe('timeline');
    expect(displayWords(options, shown({ view: 'ranked' }))).toBe('ranked');
  });
});
