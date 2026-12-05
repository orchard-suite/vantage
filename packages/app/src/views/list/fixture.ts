/**
 * A list for the engine's tests, from the fixture world: a shop's work by
 * state, with sizes as a label to lane by, an owner, and one part under an
 * outcome. `o` changes any part of the source; `d` any part of the display.
 */
import type { Display, DisplayOptions } from '../../../../hub/src/web/list/display.ts';
import type { ListRow, ListSource } from '../../../../hub/src/web/list/model.ts';

const row = (key: string, title: string, state: string, size: string, o: Partial<ListRow> = {}): ListRow => ({
  key,
  title,
  href: `/w/shop/work/${key}`,
  cls: state === 'done' ? 'done' : state === 'doing' ? 'in-progress' : 'not-started',
  line: state,
  cells: { 'l-size': { kind: 'text', text: size, tone: 'size' }, owner: { kind: 'person', who: 'user@example.com' } },
  groups: { state, 'l-size': size, owner: 'user@example.com', none: 'all' },
  movable: state !== 'done',
  ...o,
});

export const ROWS: readonly ListRow[] = [
  row('SW-1', 'Shoppers check out fast', 'open', 'L'),
  row('SW-2', 'Cache the price list', 'doing', 'M', { parent: 'SW-1' }),
  row('SW-3', 'Refunds settle the same day', 'open', 'S'),
  row('SW-4', 'Old reports retired', 'done', 'S', { quiet: true }),
];

export const OPTIONS: DisplayOptions = {
  views: ['list', 'board', 'backlog', 'timeline', 'path', 'table', 'tree'],
  groups: [
    { id: 'state', text: 'State' },
    { id: 'l-size', text: 'Size' },
    { id: 'none', text: 'None' },
  ],
  orders: [
    { id: 'rank', text: 'Hand order' },
    { id: 'updated', text: 'Updated' },
  ],
  props: [
    { id: 'l-size', text: 'Size' },
    { id: 'owner', text: 'Owner' },
  ],
  columns: 'state',
  fallback: { view: 'board', base: { group: 'state', order: 'rank', props: ['l-size', 'owner'], density: 'comfortable' } },
};

export function source(o: Partial<ListSource> = {}): ListSource {
  return {
    label: 'Views of SW',
    rows: ROWS,
    total: ROWS.length,
    props: OPTIONS.props,
    groupings: [
      {
        id: 'state',
        text: 'State',
        groups: [
          { id: 'open', text: 'Open', mark: { kind: 'ring', cls: 'not-started' }, drop: { move: 'open' } },
          { id: 'doing', text: 'Doing', mark: { kind: 'ring', cls: 'in-progress' }, drop: { move: 'doing' }, limit: { most: 1, now: 2 } },
          { id: 'done', text: 'Done', drop: { move: 'done' }, note: 'Holds Done, Dropped' },
          { id: 'waiting', text: 'Waiting', drop: { move: 'waiting' }, folded: true },
        ],
      },
      {
        id: 'l-size',
        text: 'Size',
        groups: [
          { id: 'S', text: 'S', drop: { label: 'size', value: 'S' } },
          { id: 'M', text: 'M', drop: { label: 'size', value: 'M' } },
          { id: 'L', text: 'L', drop: { label: 'size', value: 'L' } },
        ],
      },
      { id: 'none', text: 'None', groups: [{ id: 'all', text: 'All' }] },
    ],
    options: OPTIONS,
    author: true,
    pick: true,
    add: { kind: 'SW', start: 'open' },
    ranked: true,
    mount: { timeline: { kind: 'SW', title: 'Shop work', look: 'timeline', query: {}, memory: 'rm.SW', pick: false, fixed: true } },
    empty: { html: '<b>Nothing matches.</b> Clear the filter.' },
    ...o,
  };
}

export const display = (o: Partial<Display> = {}): Display => ({ view: 'board', group: 'state', lanes: 'none', order: 'rank', props: ['l-size', 'owner'], density: 'comfortable', ...o });
