// upstream: t3code markdown.render@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * The engine's dialect, in the shapes an agent writes it. The cases are
 * T3 Code's engine test, kept where the dialect is ours too: this engine
 * shows HTML as its text, and builds no footnotes, math, or file links.
 */
import { describe, expect, test } from 'bun:test';
import type { Element, Root } from 'hast';
import { toHtml } from 'hast-util-to-html';
import { markdownHast } from './markdown-hast.ts';

const html = (markdown: string, breaks = false): string => toHtml(markdownHast(markdown, { breaks, math: false }));

const CASES: ReadonlyArray<readonly [markdown: string, html: string]> = [
  [
    '| a | b |\n|:-|-:|\n| `x \\| y` | **2** |\n| 3 |',
    '<table dir="ltr"><thead><tr><th align="left">a</th><th align="right">b</th></tr></thead><tbody><tr><td align="left"><code data-inline-code="" dir="ltr">x | y</code></td><td align="right"><strong>2</strong></td></tr><tr><td align="left">3</td><td align="right"></td></tr></tbody></table>',
  ],
  [
    '- [ ] open\n- [x] done\n- [X]   spaced',
    '<ul class="contains-task-list" dir="ltr"><li class="task-list-item"><input type="checkbox" disabled> open</li><li class="task-list-item"><input type="checkbox" checked disabled> done</li><li class="task-list-item"><input type="checkbox" checked disabled>   spaced</li></ul>',
  ],
  [
    'See www.example.com/a_(b), https://x.dev/path?q=1. and me@example.com!',
    '<p dir="ltr">See <span class="has-[[data-slot=context-chip-label]]:whitespace-nowrap"><a href="http://www.example.com/a_(b)">www.example.com/a_(b)</a>,</span> <span class="has-[[data-slot=context-chip-label]]:whitespace-nowrap"><a href="https://x.dev/path?q=1">https://x.dev/path?q=1</a>.</span> and <span class="has-[[data-slot=context-chip-label]]:whitespace-nowrap"><a href="mailto:me@example.com">me@example.com</a>!</span></p>',
  ],
  ['> [!NOTE]\n> An alert\n\n> [!warning] lower\n> case', '<blockquote data-alert="note" dir="ltr"><p>An alert</p></blockquote><blockquote dir="ltr"><p>[!warning] lower\ncase</p></blockquote>'],
  ['&copy; &#x1F600; &bogus; &#0; \\& *a **b** c*', '<p dir="ltr">© 😀 &#x26;bogus; � &#x26; <em>a <strong>b</strong> c</em></p>'],
  ['```ts title="a.ts"\nconst a = 1;\n```', '<pre><code class="language-ts" data-code-meta="title=&#x22;a.ts&#x22;">const a = 1;\n</code></pre>'],
  [
    '**已返回总部工作。**据美联社报道\n\n**英伟达宣布恢复其总裁、CEO 和董事职务。**公司于美国当地时间11月23日发布公告',
    '<p dir="ltr"><strong>已返回总部工作。</strong>据美联社报道</p><p dir="ltr"><strong>英伟达宣布恢复其总裁、CEO 和董事职务。</strong>公司于美国当地时间11月23日发布公告</p>',
  ],
  ['Cost ~5 and ~~gone~~ in an answer.', '<p dir="ltr">Cost ~5 and <del>gone</del> in an answer.</p>'],
  ['Hard  \nbreak and a\\\nbackslash', '<p dir="ltr">Hard<br>\nbreak and a<br>\nbackslash</p>'],
  ['## Step one\n\n## Step one', '<h2 id="user-content-step-one" dir="ltr">Step one</h2><h2 id="user-content-step-one-1" dir="ltr">Step one</h2>'],
];

describe('markdownHast', () => {
  test.each(CASES)('draws %j', (markdown, expected) => {
    expect(html(markdown)).toBe(expected);
  });

  test('breaks a line where the text does, when asked', () => {
    const markdown = 'one\ntwo **three\nfour**\n\n- item\n  next\n  - sub\n\n```\nkept\nlines\n```';
    expect(html(markdown, true)).toBe('<p dir="ltr">one<br>\ntwo <strong>three<br>\nfour</strong></p><ul dir="ltr"><li>item<br>\nnext<ul><li>sub</li></ul></li></ul><pre><code>kept\nlines\n</code></pre>');
  });

  test('shows HTML as its text, and a link the browser must not follow as its words', () => {
    expect(html('a <b>x</b> and <https://a.dev>')).toBe('<p dir="ltr">a &#x3C;b>x&#x3C;/b> and <a href="https://a.dev">https://a.dev</a></p>');
    expect(html('<script>alert(1)</script>\n\n[bad](javascript:alert(1))')).not.toMatch(/<script|href=/);
  });

  test('leaves a file name that looks like a web address alone', () => {
    expect(html('Read README.md and main.py.')).toBe('<p dir="ltr">Read README.md and main.py.</p>');
  });

  test('keeps a Windows path as it is written', () => {
    expect(html(String.raw`see C:\me\.app\shot.png and D:\a*b*\[c].`)).toBe(String.raw`<p dir="ltr">see C:\me\.app\shot.png and D:\a*b*\[c].</p>`);
    // A path can be a link's words: the path ends before the `]` that closes them.
    expect(html(String.raw`[C:\work\page.tsx](https://example.com)`)).toBe(String.raw`<p dir="ltr"><a href="https://example.com">C:\work\page.tsx</a></p>`);
    // Emphasis around a path still closes, and a word that only ends in a colon is no path.
    expect(html(String.raw`**C:\Users\me** and note: \*kept\*`)).toBe(String.raw`<p dir="ltr"><strong>C:\Users\me</strong> and note: *kept*</p>`);
    expect(html('see https://example.com/a_b_ now')).toBe('<p dir="ltr">see <a href="https://example.com/a_b_">https://example.com/a_b_</a> now</p>');
  });

  test('an alert keeps its words when line breaks are on', () => {
    expect(html('> [!TIP]\n> Try it', true)).toBe('<blockquote data-alert="tip" dir="ltr"><p>Try it</p></blockquote>');
    expect(html('> [!TIP]\n> **Try** it')).toBe('<blockquote data-alert="tip" dir="ltr"><p><strong>Try</strong> it</p></blockquote>');
    expect(html('> [!TIP] **Try** it')).toBe('<blockquote dir="ltr"><p>[!TIP] <strong>Try</strong> it</p></blockquote>');
  });

  test('a code block knows where it sits in the source, in a quote and in a list too', () => {
    const markdown = 'é [a](u)\n\n```sh\nls\n```\n\n> ~~~\n> quoted\n> ~~~\n\n- item\n\n  ```\n  open';
    const slices: string[] = [];
    const visit = (node: Root | Element): void => {
      for (const child of node.children) {
        if (child.type !== 'element') continue;
        if (child.position) slices.push(markdown.slice(child.position.start.offset, child.position.end.offset));
        visit(child);
      }
    };
    visit(markdownHast(markdown, { breaks: false, math: false }));
    expect(slices).toEqual(['```sh\nls\n```', '~~~\n> quoted\n> ~~~', '```\n  open']);
  });

  test('reads Windows line ends as it reads the others', () => {
    const markdown = 'one\r\n\r\n```sh\r\nls\r\n```\r\n\r\ntwo';
    const pre = markdownHast(markdown, { breaks: false, math: false }).children[1];
    expect(markdown.slice(pre?.position?.start.offset, pre?.position?.end.offset)).toBe('```sh\r\nls\r\n```');
  });
});
