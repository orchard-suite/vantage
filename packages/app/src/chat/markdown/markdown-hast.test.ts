// upstream: t3code markdown.render@04b3b6b2b9f200239a4b6a443add5031b71d4613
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

describe('markdownHast', () => {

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
