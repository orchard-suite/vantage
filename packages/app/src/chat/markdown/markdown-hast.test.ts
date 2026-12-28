// upstream: t3code markdown.render@04b3b6b2b9f200239a4b6a443add5031b71d4613
/**
 * The engine's dialect, in the shapes an agent writes it. The cases are
 * T3 Code's engine test, kept where the dialect is ours too: this engine
 * keeps a tag it does not draw as its text, and builds no footnotes, math, or file links.
 */
import { describe, expect, test } from 'bun:test';
import type { Element, Root } from 'hast';
import { toHtml } from 'hast-util-to-html';
import { markdownHast } from './markdown-hast.ts';

const html = (markdown: string, breaks = false): string => toHtml(markdownHast(markdown, { breaks, math: false }));

describe('markdownHast', () => {

  test('draws the HTML on the safe list, with the Markdown inside it', () => {
    expect(html('a <b>x</b> and <https://a.dev>')).toBe('<p dir="ltr">a <b>x</b> and <a href="https://a.dev">https://a.dev</a></p>');
    expect(html('<details>\n<summary>More</summary>\n\nHidden **bold**\n\n- [x] done\n\n</details>')).toBe(
      '<details dir="ltr">\n<summary>More</summary>\n<p>Hidden <strong>bold</strong></p><ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" checked disabled> done</li></ul></details>',
    );
    expect(html('| a |\n| - |\n| one<br>two |')).toContain('<td>one<br>two</td>');
    expect(html('x <!-- note --> y')).toBe('<p dir="ltr">x  y</p>');
  });

  test('keeps a tag that does not draw as the words it was written as', () => {
    expect(html('Run make land BRANCH=<branch> now')).toBe('<p dir="ltr">Run make land BRANCH=&#x3C;branch> now</p>');
    expect(html('<item>\n**bold**\n</item>')).toBe('<p dir="ltr">&#x3C;item>\n<strong>bold</strong>\n&#x3C;/item></p>');
  });

  test('never lets HTML in an answer run a script, style the page, or load a page or a picture past the rules', () => {
    const page = html(
      [
        '<details onclick="x()" style="position:fixed" class="fixed"><summary>S</summary><script>alert(1)</script><style>*{}</style><iframe src="/a"></iframe><img src="x" onerror="x()"><a href="javascript:x()">bad</a><span data-markdown-copy="rm">c</span></details>',
        '[bad](javascript:alert(1))',
        '<picture><source srcset="https://a.dev/x.png"><img src="/x.png"></picture>',
        '<svg onload="x()"></svg> <form action="/signout"><button>b</button></form>',
      ].join('\n\n'),
    );
    expect(page).not.toMatch(/<(?:script|style|iframe|svg|form|button|source)|<[^>]*(?:javascript:|\son\w+=|style=|class=|data-markdown-copy)/);
  });

  test('keeps a formula, a code block, and an alert beside HTML', () => {
    const page = toHtml(markdownHast('<details>\n\n$x^2$\n\n```ts title="a"\n1 < 2\n```\n\n> [!NOTE]\n> n\n\n</details>', { breaks: false, math: true }));
    expect(page).toContain('data-markdown-math="inline" data-markdown-copy="\\(x^2\\)"');
    expect(page).toContain('<code class="language-ts" data-code-meta="title=&#x22;a&#x22;">1 &#x3C; 2\n</code>');
    expect(page).toContain('<blockquote data-alert="note">');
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
