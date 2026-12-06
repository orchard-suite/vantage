// upstream: t3code markdown.code@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * Highlighted code as elements: a `pre` holding one `span.line` per line.
 * While code streams in, a line that is finished is colored once and kept:
 * the grammar's state at the end of the last finished line is where the
 * next piece starts, so only the line still being written is read again.
 */
import type { Element, ElementContent, Root } from 'hast';
import type { GrammarState, ThemedToken } from 'shiki/core';
import { CODE_THEME, type SyntaxHighlighter } from './syntax-highlighting.ts';

function tokenStyle(token: ThemedToken): string | undefined {
  const parts: string[] = [];
  if (token.color) parts.push(`color:${token.color}`);
  if (token.bgColor) parts.push(`background-color:${token.bgColor}`);
  // The font style is a set of bits, and a style that is not set is below zero.
  const font = token.fontStyle ?? 0;
  if (font > 0 && font & 1) parts.push('font-style:italic');
  if (font > 0 && font & 2) parts.push('font-weight:bold');
  if (font > 0 && font & 4) parts.push('text-decoration:underline');
  if (font > 0 && font & 8) parts.push('text-decoration:line-through');
  return parts.length > 0 ? parts.join(';') : undefined;
}

function renderTokenLines(lines: readonly (readonly ThemedToken[])[]): Element[] {
  return lines.map((tokens) => ({
    type: 'element',
    tagName: 'span',
    properties: { class: 'line' },
    children: tokens.map((token) => {
      const style = tokenStyle(token);
      return { type: 'element', tagName: 'span', properties: style ? { style } : {}, children: [{ type: 'text', value: token.content }] };
    }),
  }));
}

function highlightedDocument(lines: readonly Element[]): Root {
  return {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'pre',
        properties: { class: 'shiki', tabIndex: 0 },
        children: [
          {
            type: 'element',
            tagName: 'code',
            properties: {},
            children: lines.flatMap((line, index): ElementContent[] => (index === 0 ? [line] : [{ type: 'text', value: '\n' }, line])),
          },
        ],
      },
    ],
  };
}

export function highlightCodeToHast(highlighter: SyntaxHighlighter, code: string, language: string): Root {
  return highlightedDocument(renderTokenLines(highlighter.codeToTokens(code, { lang: language, theme: CODE_THEME }).tokens));
}

export function createIncrementalHighlightedDocument(highlighter: SyntaxHighlighter, language: string) {
  /** The code whose lines are finished and kept, each with its line break. */
  let finished = '';
  let state: GrammarState | undefined;
  const completedLines: Element[] = [];

  function dispose(): void {
    finished = '';
    state = undefined;
    completedLines.length = 0;
  }

  const tokensOf = (code: string) => highlighter.codeToTokens(code, { lang: language, theme: CODE_THEME, ...(state ? { grammarState: state } : {}) });

  return Object.assign(
    (code: string): Root => {
      // Terminal colors and Windows line ends are read over the whole source.
      if (language === 'ansi' || code.includes('\r')) {
        dispose();
        return highlightCodeToHast(highlighter, code, language);
      }
      if (!code.startsWith(finished)) dispose();
      const end = code.lastIndexOf('\n') + 1;
      if (end > finished.length) {
        // The piece ends before its last line break, so it holds whole lines only.
        const result = tokensOf(code.slice(finished.length, end - 1));
        // Without the grammar's state the next piece cannot start where this one ended.
        if (!result.grammarState) {
          dispose();
          return highlightCodeToHast(highlighter, code, language);
        }
        completedLines.push(...renderTokenLines(result.tokens));
        state = result.grammarState;
        finished = code.slice(0, end);
      }
      // Finished lines keep their identity while the last line changes.
      return highlightedDocument([...completedLines, ...renderTokenLines(tokensOf(code.slice(finished.length)).tokens)]);
    },
    { dispose },
  );
}
