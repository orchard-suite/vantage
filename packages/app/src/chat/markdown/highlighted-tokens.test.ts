// upstream: t3code apps/web/src/components/chat/HighlightedTokens.test.ts@67bcb9f534a8b47e70216b15a085c615296f94b3
import { describe, expect, it } from "bun:test";

import { keyedLines } from "./highlighted-tokens.tsx";

function tokensOf(...contents: string[]) {
  let offset = 0;
  return contents.map((content) => {
    const token = { content, offset };
    offset += content.length;
    return token;
  });
}

describe("keyedLines", () => {
  it.each(["git status\ngit diff"])("renders the same text as the source: %j", (code) => {
    const lines = code.split(/\r?\n/u).map((line) => tokensOf(line));
    const rendered = keyedLines(code, lines)
      .map(({ tokens, ending }) => tokens.map((token) => token.content).join("") + ending)
      .join("");
    expect(rendered).toBe(code);
  });
});
