import { describe, expect, test } from 'bun:test';
import { lintItem, lintLine } from './lint.ts';
import { DEFAULT_EXAMPLES, DEFAULT_WRITING, WritingSchema } from './settings.ts';

const body = (s: string): string => s.replace(/^---[\s\S]*?---\n/, '');

describe('what reads hard in an item (VAN-3150)', () => {
  test('every default example reads clean', () => {
    for (const e of DEFAULT_EXAMPLES) expect(lintItem(DEFAULT_WRITING, { body: body(e.text) })).toEqual([]);
  });

  test('a long title, an opening that starts with a section, and a long opening each warn', () => {
    expect(lintItem(DEFAULT_WRITING, { title: 'x'.repeat(70) })).toEqual(["the title is 70 characters; keep it to 65, in the reader's words"]);
    expect(lintItem(DEFAULT_WRITING, { body: '## Done when\n\n- It works.' })[0]).toContain('open with a line or two');
    expect(lintItem(DEFAULT_WRITING, { body: `${'word '.repeat(40)}\n\n## Done when\n- It works.` })[0]).toContain('the opening is 199 characters; keep it to 160');
  });

  test('a Done when line that is long or holds code warns; its nested check may hold either', () => {
    const long = `Shoppers see prices.\n\n## Why\nPrices are slow.\n\n## Done when\n- ${'word '.repeat(30)}\n- The \`make check\` target renders both.\n- Prices show.\n  - \`bun test prices.test.ts\` passes with ${'every '.repeat(30)}case.`;
    expect(lintItem(DEFAULT_WRITING, { body: long })).toEqual([
      'Done when line 1 is 30 words; keep it to 25 and put the exact check in a bullet under it',
      'Done when line 2 holds code; say what a person sees, and put the code in a bullet under it',
    ]);
  });

  test('a long item with no Why is asked for one', () => {
    const b = `Shoppers see prices.\n\n## Done when\n- Prices show.\n\n## For the agent\n${'Read the cache first. '.repeat(25)}`;
    expect(lintItem(DEFAULT_WRITING, { body: b })).toEqual(['say why under ## Why: the problem someone has today, in two to four sentences']);
  });

  test('a key named alone above the last section warns; a titled key, a link with a title, code, and the last section do not', () => {
    const b = 'Under SHOP-2001 and [SHOPW-4](https://hub.example.com/x), prices change.\n\n## Why\nSHOP-2002 (Prices come from one cache) holds. `SHOP-2003` too, in UTF-8.\n\n## Done when\n- Prices show.\n  - SHOP-2004 says how.\n\n## For the agent\n- SHOP-2005.';
    expect(lintItem(DEFAULT_WRITING, { body: b })).toEqual(['SHOP-2001, SHOPW-4 are named by key alone above ## For the agent; give each its title, as SHOP-2001 (its title), or say what it decided']);
    expect(lintItem(DEFAULT_WRITING, { body: 'See [SHOP-2001 (Prices come from one cache)](https://hub.example.com/r).' })).toEqual([]);
  });

  test("the organization's own section names and limits are the ones checked", () => {
    const w = WritingSchema.parse({ limits: { line: 8 }, sections: { agent: 'Details' } });
    const b = 'Prices change.\n\n## Done when\n- Every price shows in under one second for shoppers.\n\n## Details\n- SHOP-2001.';
    expect(lintItem(w, { body: b })).toEqual(['Done when line 1 is 9 words; keep it to 8 and put the exact check in a bullet under it']);
  });

  test('the answer names the topic and numbers what to fix, or adds nothing', () => {
    expect(lintLine([])).toBe('');
    expect(lintLine(['a', 'b'])).toBe('\nreads hard for a person (guide#writing-an-item): 1) a; 2) b');
  });
});
