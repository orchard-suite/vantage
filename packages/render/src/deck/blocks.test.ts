import { expect, test } from 'bun:test';
import type { DeckRows, DeckSets } from './blocks.ts';
import { parseDeck } from './parse.ts';

const names = (): undefined => undefined;

const ROWS: DeckRows = {
  columns: [{ id: 'day', title: 'Day' }, { id: 'orders', title: 'Orders' }, { id: 'paid', title: 'Paid', unit: '%', decimals: 1 }],
  rows: [['Mon', 10, 99.5], ['Tue', 30, 99.9], ['Wed', 20, 99.7]],
  read: '2026-11-28T14:05:00.000Z',
  from: 'catalog: orders by day',
};

function sets(rows: Record<string, DeckRows | undefined>): DeckSets {
  return { names: new Set(Object.keys(rows)), rows: (s) => rows[s] };
}

const fence = (kind: string, ...lines: string[]): string => ['```' + kind, ...lines, '```'].join('\n');

test('a slide block shows its data set right: each number worked out, its own rows static, a source that did not answer marked stale', () => {
  // a stats block works out each number over a column of its data set, as an Orrery report does
  {
    const d = parseDeck(`## Week\n\n${fence('stats', 'data: orders', 'items:', '  - { name: n, title: orders, of: sum, column: orders }', '  - { name: m, title: most, of: max, column: Orders }', '  - { name: p, title: paid, of: avg, column: paid }', '  - { name: c, title: days }')}`, names, sets({ orders: ROWS }));
    expect(d.problems).toEqual([]);
    expect(d.slides[0]!.layout).toBe('stats');
    expect(d.slides[0]!.stats).toEqual([{ value: '60', label: 'orders' }, { value: '30', label: 'most' }, { value: '99.7%', label: 'paid' }, { value: '3', label: 'days' }]);
    expect(d.slides[0]!.source).toEqual({ said: 'From catalog: orders by day, as of 2026-11-28 14:05 UTC', stale: false });
  }
  // a block may hold its rows itself, and is then static
  {
    const d = parseDeck(`## Plan\n\n${fence('table', 'columns: [step, when]', 'rows:', '  - { step: Cut over, when: May, owner: ops }', '  - { step: Retire, when: June }')}`, names, sets({}));
    expect(d.problems).toEqual([]);
    expect(d.slides[0]!.table).toEqual({ header: ['step', 'when'], rows: [['Cut over', 'May'], ['Retire', 'June']] });
    expect(d.slides[0]!.source).toBeUndefined();
  }
  // a source that did not answer leaves its last rows on the slide, marked stale; one with none says so
  {
    const stale = parseDeck(`## T\n\n${fence('table', 'data: orders', 'limit: 2')}`, names, sets({ orders: { ...ROWS, stale: 'timed out' } }));
    expect(stale.slides[0]!.table!.rows).toHaveLength(2);
    expect(stale.slides[0]!.source!.stale).toBe(true);
    const none = parseDeck(`## T\n\n${fence('stats', 'data: orders', 'items:', '  - { title: n, of: count }')}`, names, sets({ orders: undefined }));
    expect(none.slides[0]!.stats).toEqual([{ value: 'n/a', label: 'n' }]);
    expect(none.slides[0]!.source).toEqual({ said: 'No rows from orders yet', stale: true });
  }
});

test('a block that names an unknown data set, an unknown key, or a delta chart is refused with its line', () => {
  const d = parseDeck(`## A\n\n${fence('chart', 'data: missing')}\n\n## B\n\n${fence('table', 'data: orders', 'health: {}')}\n\n## C\n\n${fence('chart', 'type: delta', 'data: orders')}`, names, sets({ orders: ROWS }));
  expect(d.problems.map((p) => [p.line, p.message])).toEqual([
    [3, 'the deck has no data set missing; name it under the view\'s data: (guide#deck-slides)'],
    [9, 'a table block has no health; it takes data, rows, columns, limit, title'],
    [16, 'a delta chart compares a report with its edition before, and a deck has no editions; use bars'],
  ]);
});
