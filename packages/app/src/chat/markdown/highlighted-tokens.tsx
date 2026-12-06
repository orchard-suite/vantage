// upstream: t3code markdown.code@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * Code colored in a line of text, outside a code block: a command a row
 * names, say. It suspends while the language's grammar loads, so the plain
 * text is the Suspense fallback. With `wordClassName` each word is its own
 * element, so a long command wraps between words.
 */
import { use, type CSSProperties } from 'react';
import { CODE_THEME, getSyntaxHighlighterPromise } from './syntax-highlighting.ts';

export interface SyntaxToken {
  readonly content: string;
  readonly offset: number;
  readonly color?: string | undefined;
  readonly fontStyle?: number | undefined;
}

function syntaxTokenStyle(token: SyntaxToken): CSSProperties {
  // The font style is a set of bits, and a style that is not set is below zero.
  const fontStyle = Math.max(token.fontStyle ?? 0, 0);
  return {
    ...(token.color ? { color: token.color } : {}),
    ...(fontStyle & 1 ? { fontStyle: 'italic' } : {}),
    ...(fontStyle & 2 ? { fontWeight: 700 } : {}),
    ...(fontStyle & 4 ? { textDecoration: 'underline' } : {}),
  };
}

export function HighlightedTokens({ code, language, wordClassName }: { readonly code: string; readonly language: string; readonly wordClassName?: string }) {
  const highlighter = use(getSyntaxHighlighterPromise(language));
  const lines = keyedLines(code, highlighter.codeToTokens(code, { lang: language, theme: CODE_THEME }).tokens);

  return (
    <>
      {lines.map(({ key, tokens, ending }) => (
        <span key={key}>
          {wordClassName
            ? wordsOf(tokens).map((part) =>
                typeof part === 'string' ? (
                  part
                ) : (
                  <span key={part.key} className={wordClassName}>
                    {part.pieces.map((piece) => (
                      <span key={piece.key} style={syntaxTokenStyle(piece.token)}>
                        {piece.text}
                      </span>
                    ))}
                  </span>
                ),
              )
            : tokens.map((token) => (
                <span key={`${token.offset}:${token.content}`} style={syntaxTokenStyle(token)}>
                  {token.content}
                </span>
              ))}
          {ending}
        </span>
      ))}
    </>
  );
}

/** Each line with its own line end: the highlighter strips both forms, and the source says which it was. */
export function keyedLines<Token extends SyntaxToken>(code: string, lines: ReadonlyArray<ReadonlyArray<Token>>) {
  const endings = code.match(/\r?\n/gu) ?? [];
  let lineStart = 0;
  return lines.map((tokens, index) => {
    const text = tokens.map((token) => token.content).join('');
    const key = `${lineStart}:${text}`;
    const ending = endings[index] ?? '';
    lineStart += text.length + ending.length;
    return { key, tokens, ending };
  });
}

interface Word {
  readonly key: string;
  readonly pieces: Array<{ key: string; text: string; token: SyntaxToken }>;
}

function wordsOf(tokens: ReadonlyArray<SyntaxToken>): Array<string | Word> {
  const parts: Array<string | Word> = [];
  let word: Word | null = null;
  for (const token of tokens) {
    let offset = token.offset;
    for (const text of token.content.split(/(\s+)/u)) {
      if (text === '') continue;
      if (/^\s/u.test(text)) {
        parts.push(text);
        word = null;
      } else {
        if (!word) {
          word = { key: String(offset), pieces: [] };
          parts.push(word);
        }
        word.pieces.push({ key: String(offset), text, token });
      }
      offset += text.length;
    }
  }
  return parts;
}
