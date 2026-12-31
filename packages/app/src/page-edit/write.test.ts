/** The page editor writes the Markdown it read (VAN-3046): what a person left alone byte for byte, and what they changed so it reads back the same. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { readPage, type Shape } from './read.ts';
import { writePage } from './write.ts';

/** A page's blocks as the editor hands them back, each naming the block it was read as. */
const opened = (markdown: string) => {
  const page = readPage(markdown);
  return { page, blocks: page.blocks.map((b, at): Shape => ({ ...b.shape, attrs: { ...b.shape.attrs, at } })) };
};
const text = (words: string, ...marks: string[]): Shape => ({ type: 'text', text: words, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const para = (...content: Shape[]): Shape => ({ type: 'paragraph', content });
const alone = (...blocks: Shape[]) => writePage(blocks, { blocks: [], tail: '' });

const PAGE = `Intro with [[orders]],
wrapped by hand, and __odd__ marks.
## Tight heading {#tight}
* one
* two   

[ref]: https://shop.example/a "A"

| a | b |
|---|---|
| 1 | 2 |

::: restricted
Secret.
:::
Last [words][ref].


`;

describe('the Markdown a page editor writes', () => {
  test('gives back every byte of a page nobody changed, and changes only the block that was', () => {
    const { page, blocks } = opened(PAGE);
    expect(writePage(blocks, page)).toEqual({ markdown: PAGE, exact: true });
    const edited = blocks.map((b) => (b.type === 'heading' ? { ...b, content: [text('New heading')] } : b));
    expect(writePage(edited, page)).toEqual({ markdown: PAGE.replace('## Tight heading', '## New heading').replace('marks.\n##', 'marks.\n\n##'), exact: true });
    expect(writePage([...blocks.slice(1), blocks[0]!], page).exact).toBe(true);
  });

  test("a guide page's every block, written again from nothing, reads back the same", () => {
    const page = readPage(readFileSync(resolve(import.meta.dir, '../../../../guide/pages/pages.md'), 'utf8'));
    expect(page.blocks.filter((b) => !alone(b.shape).exact).map((b) => b.source)).toEqual([]);
  });

  test('words that look like Markdown stay words, and plain ones are never escaped', () => {
    const cases: [Shape[], string][] = [
      [[para(text('snake_case & a * b, 5 < 6, C#'))], 'snake_case & a * b, 5 < 6, C#\n'],
      [[para(text('# not a heading'))], '\\# not a heading\n'],
      [[para(text('1. not a list'))], '1\\. not a list\n'],
      [[para(text('*stars* and [[orders]]'))], '\\*stars\\* and \\[\\[orders\\]\\]\n'],
      [[para(text('bold ', 'bold'), text('then '), text('both', 'bold', 'italic'), text(' on', 'italic'))], '**bold** then ***both** on*\n'],
      [[para(text('"quoted"', 'bold'), text('s'))], '**"quoted"**&#115;\n'],
      [[para(text('a'), { type: 'hardBreak' }, text('b')), para(), para(text('c'))], 'a\\\nb\n\nc\n'],
    ];
    for (const [blocks, markdown] of cases) expect(alone(...blocks)).toEqual({ markdown, exact: true });
  });

  test('two lists side by side stay two, and a rule under words is no heading', () => {
    const list = (...items: Shape[]): Shape => ({ type: 'bulletList', attrs: { marker: '-' }, content: items });
    const item = (...content: Shape[]): Shape => ({ type: 'listItem', content });
    const two = alone(list(item(para(text('a')))), list(item(para(text('b')), { type: 'horizontalRule' })));
    expect(two).toEqual({ markdown: '- a\n\n* b\n  ___\n', exact: true });
  });
});
