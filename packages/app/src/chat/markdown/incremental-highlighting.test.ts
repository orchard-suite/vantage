// upstream: t3code markdown.code@67bcb9f534a8b47e70216b15a085c615296f94b3
import { describe, expect, test } from 'bun:test';
import { toHtml } from 'hast-util-to-html';
import { createIncrementalHighlightedDocument, highlightCodeToHast } from './incremental-highlighting.ts';
import { getSyntaxHighlighterPromise } from './syntax-highlighting.ts';

describe('incremental code highlighting', () => {

  test('keeps a finished line as it was while the last line grows', async () => {
    const highlighter = await getSyntaxHighlighterPromise('typescript');
    const highlight = createIncrementalHighlightedDocument(highlighter, 'typescript');
    const lineOne = (source: string) => {
      const pre = highlight(source).children[0];
      const code = pre?.type === 'element' ? pre.children[0] : undefined;
      return code?.type === 'element' ? code.children[0] : undefined;
    };
    const first = lineOne('const a = 1;\nconst b');
    expect(first).toBeDefined();
    expect(lineOne('const a = 1;\nconst b = 2;')).toBe(first);
    highlight.dispose();
  });

  test('resets after edits and truncation, including edits to a completed line', async () => {
    const highlighter = await getSyntaxHighlighterPromise('typescript');
    const highlight = createIncrementalHighlightedDocument(highlighter, 'typescript');
    const inputs = ['/* open\ncomment\n', '/* open\ncomment\n*/\nconst x = 1;', 'const edited = 2;\nconst x = 1;', 'const edited = 2;\nconst x = 10;', 'const edited = 2;\n', '', '\n\n\nconst fresh = true;\n'];
    for (const text of inputs) {
      expect(toHtml(highlight(text))).toBe(toHtml(highlightCodeToHast(highlighter, text, 'typescript')));
    }
    highlight.dispose();
  });

});
