// upstream: t3code markdown.code@67bcb9f534a8b47e70216b15a085c615296f94b3
import { describe, expect, test } from 'bun:test';
import { toHtml } from 'hast-util-to-html';
import { createIncrementalHighlightedDocument, highlightCodeToHast } from './incremental-highlighting.ts';
import { getSyntaxHighlighterPromise, grammarOf } from './syntax-highlighting.ts';

const samples = {
  typescript: '/* multi\nline comment */\nconst x = `template\n${1 + 2}`;\nconst re = /abc/;\n',
  python: '#!/usr/bin/python\nx = """multi\nline"""\nprint(x)\n',
  bash: '#!/bin/bash\ncat <<EOF\nhello\nEOF\necho hi\n',
  html: '<script>\nconst x = 1;\n</script>\n<style>\np {color:red;}\n</style>\n',
  markdown: '# heading\n\n```ts\nconst a = 1;\n```\n\ntext\n',
  rust: 'fn main() {\n let x = r#"multi\nline"#;\n}\n',
  tsx: 'const element = <div\n className="x">\n{value}\n</div>;\n',
  json: '{\n "value": [1,\n 2, 3]\n}\n',
  yaml: 'key: |\n  multiline\n  value\nnext: true\n',
  css: '/* comment\n continued */\np::before {\n content: "text";\n}\n',
  sql: "SELECT 'multi\nline'\nFROM table_name;\n",
  text: 'plain\nwords\n',
} as const;

describe('incremental code highlighting', () => {
  test.each(Object.entries(samples))('matches the whole source at every streaming prefix in %s', async (language, code) => {
    const highlighter = await getSyntaxHighlighterPromise(language);
    const highlight = createIncrementalHighlightedDocument(highlighter, language);
    for (let end = 0; end <= code.length; end++) {
      const text = code.slice(0, end);
      expect(toHtml(highlight(text)), `prefix ${end}`).toBe(toHtml(highlightCodeToHast(highlighter, text, language)));
    }
    highlight.dispose();
  });

  test('colors code: a keyword is not the color of a string', async () => {
    const highlighter = await getSyntaxHighlighterPromise('typescript');
    const html = toHtml(highlightCodeToHast(highlighter, 'const a = "b";', 'typescript'));
    expect(html).toContain('<pre class="shiki" tabindex="0"><code><span class="line">');
    expect(html).toContain('<span style="color:var(--shiki-token-keyword)">const</span>');
    expect(html).toContain('<span style="color:var(--shiki-token-string-expression)">"b"</span>');
  });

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

  // The code block creates the document outside its plain-text fallback.
  test('creates a document for a language the highlighter has not loaded', async () => {
    const highlighter = await getSyntaxHighlighterPromise('typescript');
    expect(() => createIncrementalHighlightedDocument(highlighter, 'cobol').dispose()).not.toThrow();
  });

  test('a language with no grammar reads as plain text', async () => {
    const highlighter = await getSyntaxHighlighterPromise('no-such-language');
    expect(grammarOf(highlighter, 'no-such-language')).toBe('text');
    expect(grammarOf(await getSyntaxHighlighterPromise('ts'), 'ts')).toBe('ts');
    expect(grammarOf(highlighter, 'ansi')).toBe('ansi');
    expect(toHtml(highlightCodeToHast(highlighter, 'a < b', 'text'))).toBe('<pre class="shiki" tabindex="0"><code><span class="line"><span>a &#x3C; b</span></span></code></pre>');
  });
});
