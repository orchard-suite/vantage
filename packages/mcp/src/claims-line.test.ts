import { expect, test } from 'bun:test';
import { claimsLines } from './claims-line.ts';
import type { Rest } from './hub-http.ts';

const restAnswering = (body: unknown, seen: string[] = []): Rest => async (_method, path) => {
  seen.push(path);
  return new Response(JSON.stringify(body));
};

test('the claims line names each claimed item, counts what it leaves out with the read for the rest, and says nothing when none', async () => {
  // names each claimed item with its holder, its records, and its link
  {
    const seen: string[] = [];
    const rest = restAnswering({ total: 2, rows: [
      { key: 'SWR-4', title: 'One tree for docs', state: 'building', workspace: 'shop', holders: ['ada@example.com'], columns: { decision: 'SHOP-5020' } },
      { key: 'SWR-9', title: 'Quote titles', state: 'planned', workspace: 'shop', holders: ['ben@example.com'], columns: { decision: 'none' } },
    ] }, seen);
    const lines = await claimsLines(rest, 'https://hub.example.com/', ['SWR']);
    expect(decodeURIComponent(seen[0]!)).toContain('kind: SWR state: open -holder: none');
    expect(lines[0]).toContain('2 claimed');
    expect(lines[1]).toBe('- SWR-4 building, held by ada@example.com: One tree for docs; follows SHOP-5020 https://hub.example.com/w/shop/work/SWR-4');
    expect(lines[2]).toBe('- SWR-9 planned, held by ben@example.com: Quote titles https://hub.example.com/w/shop/work/SWR-9');
  }
  // counts what it leaves out and names the read for the rest
  {
    const rows = Array.from({ length: 10 }, (_, i) => ({ key: `SWR-${i}`, title: 't', state: 'building', workspace: 'shop', holders: ['ada@example.com'] }));
    const lines = await claimsLines(restAnswering({ total: 12, rows }), 'https://hub.example.com', ['SWR', 'SWW']);
    expect(lines.at(-1)).toBe('- and 2 more: vantage_outline "?kind: SWR,SWW state: open -holder: none"');
  }
  // says nothing when nothing is claimed or no kind is named
  {
    expect(await claimsLines(restAnswering({ total: 0, rows: [] }), 'https://hub.example.com', ['SWR'])).toEqual([]);
    expect(await claimsLines(restAnswering({}), 'https://hub.example.com', [])).toEqual([]);
  }
});

