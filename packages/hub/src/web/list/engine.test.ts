/** The list engine: each cell of a row sits in its own named column, every view draws from one source, and a display settles from its layers. */
import { describe, expect, test } from 'bun:test';
import { LIST_CSS } from './look.ts';
import { listRow, ROW_CELLS } from './views.ts';
import { drawList, displayPopover } from './engine.ts';
import { resolveDisplay, type Display, type DisplayOptions } from './display.ts';
import type { ListRow, ListSource } from './model.ts';

const options: DisplayOptions = {
  views: ['list', 'board', 'backlog', 'table', 'tree', 'timeline', 'path'],
  groups: [{ id: 'state', text: 'State' }, { id: 'owner', text: 'Owner' }, { id: 'none', text: 'None' }],
  orders: [{ id: 'rank', text: 'By hand' }, { id: 'updated', text: 'Updated' }],
  props: [{ id: 'size', text: 'Size' }, { id: 'owner', text: 'Owner' }],
  columns: 'state',
  fallback: { view: 'board', base: { group: 'state', order: 'rank', props: ['size'], density: 'comfortable' }, views: { table: { props: ['size', 'owner'] } } },
};

const row = (key: string, state: string, extra: Partial<ListRow> = {}): ListRow => ({ key, title: `A long title for ${key} that a row must never squeeze into a narrow column`, href: `/w/acme/work/${key}`, mark: '<span class="ring"></span>', chip: `<a class="key">${key}</a>`, cells: { size: '<span class="cell size">M</span>', owner: '<span>Ada</span>' }, groups: { state, owner: 'Ada' }, movable: true, ...extra });

const source = (rows: readonly ListRow[]): ListSource => ({
  label: 'Views of ACME',
  rows,
  total: rows.length,
  props: options.props,
  groupings: [{ id: 'state', text: 'State', groups: [{ id: 'open', text: 'Open', drop: { move: 'open' } }, { id: 'done', text: 'Done', drop: { move: 'done' } }] }, { id: 'none', text: 'None', groups: [] }],
  options,
  author: true,
  pick: true,
  ranked: (o) => o === 'rank',
  mount: (v) => `<div class="rm-mount" data-look="${v}"></div>`,
  empty: 'Nothing here.',
});

const shown = (d: Partial<Display>): Display => ({ view: 'list', group: 'state', lanes: 'none', order: 'rank', props: ['size'], density: 'comfortable', ...d });

describe('list rows', () => {
  // A row once laid its key, title, and pills into another list's columns, so the title took the key's 76px and each row grew hundreds of pixels tall.
  test('every cell sits in the grid column of its own name, and the title takes the flexible track', () => {
    const template = /\.ls-rows\{display:grid;grid-template-columns:([^;}]+)/.exec(LIST_CSS)?.[1] ?? '';
    expect(template).toContain('[title] minmax(0,1fr)');
    for (const name of ROW_CELLS) {
      expect(template).toContain(`[${name}]`);
      expect(LIST_CSS).toMatch(new RegExp(`\\.ls-${name}\\{grid-column:${name}[;}]`));
    }
    const html = listRow(source([]), shown({}), row('ACME-1', 'open'), { num: 1 });
    // The title cell holds the words and the line under them; every other span of the row is a cell.
    const cells = [...html.matchAll(/<span class="ls-([a-z]+)"/g)].map((m) => m[1]).filter((c) => c !== 't' && c !== 'sub');
    expect(cells).toEqual(['pick', 'grip', 'num', 'mark', 'key', 'title', 'props']);
    expect(html).not.toContain('dec-row');
  });

  test('a row opens in the peek, and one a person may order drags only in the hand order', () => {
    const src = source([row('ACME-1', 'open')]);
    expect(listRow(src, shown({}), row('ACME-1', 'open'))).toContain('data-peek="/w/acme/work/ACME-1" data-key="ACME-1" draggable="true" data-drag');
    expect(listRow(src, shown({ order: 'updated' }), row('ACME-1', 'open'))).not.toContain('data-drag');
  });
});

describe('views', () => {
  const src = source([row('ACME-1', 'open'), row('ACME-2', 'done', { quiet: true, movable: false })]);

  test('a board draws a column per group with the drop it stands for, and phone tabs for its columns', () => {
    const html = drawList(src, shown({ view: 'board' }));
    expect(html).toContain('data-col="open"');
    expect(html).toContain(`data-drop="${'{&quot;move&quot;:&quot;done&quot;}'}"`);
    expect(html).toContain('role="tablist"');
  });

  test('swimlanes draw a lane per group of a second grouping, each cell taking the change of its column and of its lane', async () => {
    const lanes = { ...src, rows: src.rows.map((r) => ({ ...r, groups: { ...r.groups, size: 'M' } })), groupings: [...src.groupings, { id: 'size', text: 'Size', groups: [{ id: 'M', text: 'M', drop: { label: 'size', value: 'M' } }] }] };
    const html = drawList(lanes, shown({ view: 'board', lanes: 'size' }));
    expect(html).toContain('class="bd-lane-h"');
    expect(html).toContain(`data-drop="${'[{&quot;move&quot;:&quot;open&quot;},{&quot;label&quot;:&quot;size&quot;,&quot;value&quot;:&quot;M&quot;}]'}"`);
    expect(resolveDisplay(options, { mine: { views: { board: { lanes: 'owner' } } } })).toMatchObject({ group: 'state', lanes: 'owner' });
    expect(resolveDisplay(options, { mine: { views: { board: { lanes: 'state' } } } })).toMatchObject({ lanes: 'none' });
  });

  test('a table names its columns, a tree nests a part under its parent, and the timeline is the source\'s mount', () => {
    expect(drawList(src, shown({ view: 'table', props: ['size', 'owner'] }))).toContain('role="columnheader">Owner');
    const tree = drawList(source([row('ACME-1', 'open'), row('ACME-3', 'open', { parent: 'ACME-1' })]), shown({ view: 'tree' }));
    expect(tree).toContain('data-depth="1" data-under="ACME-1"');
    expect(drawList(src, shown({ view: 'timeline' }))).toBe('<div class="rm-mount" data-look="timeline"></div>');
  });

  test('a backlog numbers its rows, and an empty list says so', () => {
    expect(drawList(src, shown({ view: 'backlog', group: 'none' }))).toContain('<span class="ls-num">2</span>');
    expect(drawList(source([]), shown({}))).toContain('Nothing here.');
  });

  test('the Display popover offers what the view can change, and Set default for everyone only to an author', () => {
    const d = { ...shown({ view: 'board' }), source: 'builtin' as const };
    const html = displayPopover(src, { place: 'acme/ACME', display: d, sharedWords: 'Board, by state', sharedApi: '/api/v1/workspaces/acme/displays/ACME' });
    expect(html).toContain('data-display-share');
    expect(html).toContain('data-prop="owner" aria-pressed="false"');
    expect(displayPopover(src, { place: 'acme/ACME', display: d, sharedWords: 'Board, by state' })).not.toContain('data-display-share');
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

  test('a choice the list cannot make falls to the next layer', () => {
    expect(resolveDisplay(options, { view: 'gantt', mine: { views: { board: { group: 'colour', props: ['nothing'] } } } })).toMatchObject({ view: 'board', group: 'state', props: ['size'] });
  });
});
