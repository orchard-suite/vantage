// upstream: t3code markdown.code@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * One highlighter for every code block, ready for a language once that
 * language's grammar is in. A language it has no grammar for reads as
 * plain text.
 */
import type { HighlighterCore } from 'shiki/core';

export type SyntaxHighlighter = HighlighterCore;

/** The one theme: every color in it is a CSS variable the stylesheet sets from the tokens. */
export const CODE_THEME = 'css-variables';

/** Names the highlighter reads with no grammar: plain text, and a terminal's colors. */
const NO_GRAMMAR = new Set(['text', 'plaintext', 'txt', 'plain', 'ansi']);

/** The language the highlighter reads `language` as: itself when its grammar is in, plain text when it has none. */
export function grammarOf(highlighter: SyntaxHighlighter, language: string): string {
  return NO_GRAMMAR.has(language) || highlighter.getLoadedLanguages().includes(language) ? language : 'text';
}

const highlighterPromiseCache = new Map<string, Promise<SyntaxHighlighter>>();

export function getSyntaxHighlighterPromise(language: string): Promise<SyntaxHighlighter> {
  const cached = highlighterPromiseCache.get(language);
  if (cached) return cached;

  const promise = import('./shiki.ts')
    .then((shiki) => shiki.highlighterFor(language, CODE_THEME))
    .catch((error: unknown) => {
      if (language === 'text') {
        highlighterPromiseCache.delete(language);
        throw error;
      }
      return getSyntaxHighlighterPromise('text');
    });
  highlighterPromiseCache.set(language, promise);
  return promise;
}
