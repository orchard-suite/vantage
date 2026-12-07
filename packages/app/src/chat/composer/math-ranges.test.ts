import { describe, expect, test } from 'bun:test';
import { composerMathRanges } from './math-ranges.ts';

describe('composerMathRanges', () => {
  test('finds each way a formula is written, with its source', () => {
    const text = 'Area $x_i^2$ and \\(a*b\\) then \\[c_1\\]';
    expect(composerMathRanges(text).map((r) => r.source)).toEqual(['$x_i^2$', '\\(a*b\\)', '\\[c_1\\]']);
  });

  test('leaves money, citations, and code alone', () => {
    expect(composerMathRanges('It costs $5 and $10 today')).toEqual([]);
    expect(composerMathRanges('See \\[1\\] for it')).toEqual([]);
    expect(composerMathRanges('Run `echo $x$` now')).toEqual([]);
  });

  test('a mention never starts or ends a formula', () => {
    expect(composerMathRanges('Ask @$x then $y$ ')).toEqual([{ start: 13, end: 16, source: '$y$' }]);
  });
});
