import { expect, test } from 'bun:test';
import { linesOf, tally } from './breaks.ts';
import { among, countsBy, reaches, reachesOne, rowsOf } from './rows.ts';

/** A catalog that keeps what it was asked and answers this. */
const catalog = (said: unknown) => {
  const asked: { path: string; body: unknown }[] = [];
  return { asked, call: async (_: 'GET' | 'POST', path: string, body?: unknown) => (asked.push({ path, body }), said) };
};

test('a cut is sent as clauses on the source, the only key the catalog reads, and a page is asked for whole', async () => {
  const c = catalog({ rows: [] });
  await rowsOf(c.call, 'sw_feature', [reaches('program', 'beacon'), reachesOne('service', [among('$key', ['till'])])], ['title']);
  expect(c.asked).toEqual([
    { path: '/v1/query?shaped=true&limit=2000', body: { sources: [{ blueprint: 'sw_feature', clauses: [{ field: 'r:program', op: 'eq', value: 'beacon' }, { field: 'r:service', op: 'exists', value: '', where: [{ field: '$key', op: 'in', value: '["till"]' }] }] }], columns: ['title'] } },
  ]);
});

test('a column the kind does not hold is left empty, and never moves the ones after it', async () => {
  const c = catalog({ columns: [{ id: 'title' }, { id: 'state' }], rows: [{ key: 'a', values: ['Refunds', 'released'] }] });
  expect(await rowsOf(c.call, 'sw_feature', [], ['title', 'since', 'state'])).toEqual([['Refunds', undefined, 'released']]);
});

test('a finding that judges two lines counts against each of them', async () => {
  const c = catalog({ rows: [], groups: [{ value: 'HBR-1001', count: 3 }, { value: 'HBR-1001, HBR-2002', count: 2 }, { value: ['HBR-2002'], count: 1 }] });
  expect([...tally(await countsBy(c.call, 'plat_finding', 'line'))]).toEqual([['HBR-1001', 5], ['HBR-2002', 3]]);
  expect(linesOf(null)).toEqual([]);
});
