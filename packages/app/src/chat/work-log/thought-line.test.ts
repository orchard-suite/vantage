import { describe, expect, test } from 'bun:test';
import { liveThoughtLine, sliceThoughtPreviewSource } from './thought-line.ts';

describe('liveThoughtLine', () => {
  test.each([
    ['See [Foo](https://en.wikipedia.org/wiki/Foo_(bar)) now.', 'See Foo now.'],
    ['See [Foo](https://example.com/a\\)b) now.', 'See Foo now.'],
    ['See ![diagram](img_(1).png) and [docs](https://x.dev).', 'See diagram and docs.'],
  ])('keeps only the label of a markdown link in %j', (thought, expected) => {
    expect(liveThoughtLine(thought)).toBe(expected);
  });

  test('drops italic marks around a snake_case name and keeps the name whole', () => {
    expect(liveThoughtLine('Check _tool_name_ now.')).toBe('Check tool_name now.');
    expect(liveThoughtLine('Use *quick* and _slow_ reads, not snake_case_name.')).toBe('Use quick and slow reads, not snake_case_name.');
    expect(liveThoughtLine('Read __init__ first.')).toBe('Read __init__ first.');
  });

  test.each([
    ['Use **bold**, ***both***, 这是**重点**内容 and **Read**/**Write**.', 'Use bold, both, 这是重点内容 and Read/Write.'],
    ['Use foo**bar**baz now.', 'Use foobarbaz now.'],
    ['Use **API**s, (**a note**) and **npm test**(ci) now.', 'Use APIs, (a note) and npm test(ci) now.'],
    ['Check **/usr/bin/** now.', 'Check /usr/bin/ now.'],
    ['Check **/usr/bin** now.', 'Check /usr/bin now.'],
    ['Check **/path with spaces/** now, then **/my dir/**.', 'Check /path with spaces/ now, then /my dir/.'],
    ['**Exploring apps/web/**\n\nI need to look at the rows.', 'Exploring apps/web/'],
    ['Use **multiple\nlines** now.', 'Use multiple lines now.'],
    ['**Inspecting the repo\n\nCheck packages/**', 'Inspecting the repo Check packages/**'],
    ['Compare **/*.ts, packages/**/src/**/*.ts, and dist/**.', 'Compare **/*.ts, packages/**/src/**/*.ts, and dist/**.'],
    ['Compare **/*.ts, **/foo/**, and dist/**, then verify **bold**/path and (a+b)**2 = 4.', 'Compare **/*.ts, **/foo/**, and dist/**, then verify bold/path and (a+b)**2 = 4.'],
    ['Ignore **\\node_modules and build\\** here.', 'Ignore **\\node_modules and build\\** here.'],
    ['Compute 2**3 = 8, (a+b)**(n-1), arr[i]**2, and 2 ** 3.', 'Compute 2**3 = 8, (a+b)**(n-1), arr[i]**2, and 2 ** 3.'],
    ['Square (a+b)**2 and (c)**(d), then f(**opts).', 'Square (a+b)**2 and (c)**(d), then f(**opts).'],
    ['Redacted ****1234 here.', 'Redacted ****1234 here.'],
    ['Search `**/foo/**` and `2**3` next.', 'Search **/foo/** and 2**3 next.'],
    ['Check **the `**/*.ts` glob** in dist/** now.', 'Check the **/*.ts glob in dist/** now.'],
  ])('strips bold markers and keeps literal double asterisks in %j', (thought, expected) => {
    expect(liveThoughtLine(thought)).toBe(expected);
  });

  test('a thought with no heading is its first sentence, with its marks gone', () => {
    expect(liveThoughtLine('The till sits by the door. The counter is next.')).toBe('The till sits by the door.');
    expect(liveThoughtLine('- Read the [shop](https://example.com/shop) page first')).toBe('Read the shop page first');
    expect(liveThoughtLine('先看收银台。再看柜台。')).toBe('先看收银台。');
    expect(liveThoughtLine('  \n')).toBe('');
  });
});

describe('sliceThoughtPreviewSource', () => {
  test('a short thought is read whole, and a long one from its start', () => {
    expect(sliceThoughtPreviewSource('The till.')).toBe('The till.');
    expect(sliceThoughtPreviewSource('a'.repeat(9_000))).toHaveLength(8_192);
  });

  test('the cut never falls inside one character', () => {
    const cut = sliceThoughtPreviewSource(`${'a'.repeat(8_191)}😀 and more`);
    expect(cut).toBe('a'.repeat(8_191));
  });
});

describe('formulas and escaped asterisks in a thought line', () => {
  test.each([
    ['## Reasoning\n\nUse **norm** $|x|$ and \\[x^2\\]', 'Reasoning Use norm $|x|$ and \\[x^2\\]'],
    ['**x** $a*b$', 'x $a*b$'],
  ])('keeps formulas while flattening the line: %j', (source, line) => {
    expect(liveThoughtLine(source)).toBe(line);
  });

  test.each(['Compare **/foo/**, build\\** and 2**3 * 4.', 'Compare build\\** and dist\\** now.', 'path\\\\*glob'])('keeps escaped asterisks, globs, and exponents literal: %j', (source) => {
    expect(liveThoughtLine(source)).toBe(source);
  });
});
