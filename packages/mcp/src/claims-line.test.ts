import { expect, test } from 'bun:test';
import { claimsLines, claimsRead } from './claims-line.ts';

test('the claims line names each claimed item, counts what it leaves out with the read for the rest, and says nothing when none', () => {
  expect(claimsRead(['SWR'])).toStartWith('kind: SWR state: open -holder: none');
  const lines = claimsLines('https://hub.example.com/', ['SWR'], { total: 2, rows: [
    { key: 'SWR-4', title: 'One tree for docs', state: 'building', workspace: 'shop', holders: ['ada@example.com'], columns: { decision: 'SHOP-5020' } },
    { key: 'SWR-9', title: 'Quote titles', state: 'planned', workspace: 'shop', holders: ['ben@example.com'], columns: { decision: 'none' } },
  ] });
  expect(lines[0]).toContain('2 claimed');
  expect(lines[1]).toBe('- SWR-4 building, held by ada@example.com: One tree for docs; follows SHOP-5020 https://hub.example.com/w/shop/work/SWR-4');
  expect(lines[2]).toBe('- SWR-9 planned, held by ben@example.com: Quote titles https://hub.example.com/w/shop/work/SWR-9');
  const rows = Array.from({ length: 10 }, (_, i) => ({ key: `SWR-${i}`, title: 't', state: 'building', workspace: 'shop', holders: ['ada@example.com'] }));
  expect(claimsLines('https://hub.example.com', ['SWR', 'SWW'], { total: 12, rows }).at(-1)).toBe('- and 2 more: vantage_outline "?kind: SWR,SWW state: open -holder: none"');
  expect(claimsLines('https://hub.example.com', ['SWR'], { total: 0, rows: [] })).toEqual([]);
  expect(claimsLines('https://hub.example.com', [], { total: 1, rows })).toEqual([]);
});
