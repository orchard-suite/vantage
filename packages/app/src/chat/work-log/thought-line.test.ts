import { describe, expect, test } from 'bun:test';
import { liveThoughtLine, sliceThoughtPreviewSource } from './thought-line.ts';

describe('sliceThoughtPreviewSource', () => {

  test('the cut never falls inside one character', () => {
    const cut = sliceThoughtPreviewSource(`${'a'.repeat(8_191)}😀 and more`);
    expect(cut).toBe('a'.repeat(8_191));
  });
});

describe('formulas and escaped asterisks in a thought line', () => {

  test.each(['Compare **/foo/**, build\\** and 2**3 * 4.', 'Compare build\\** and dist\\** now.', 'path\\\\*glob'])('keeps escaped asterisks, globs, and exponents literal: %j', (source) => {
    expect(liveThoughtLine(source)).toBe(source);
  });
});
