/**
 * Where a prompt holds math, so the composer keeps a formula as plain
 * source: its `*` and `_` are never emphasis and its `@` is never a
 * mention. The answer's own math rules decide what a formula is
 * (../markdown/math.logic.ts), so the composer and the transcript agree.
 * Code is never math: a backtick run skips to its matching close.
 */
import { dollarFormula, texFormula, type Formula, type TexFailures } from '../markdown/math.logic.ts';
import { collectComposerPromptInlineTokens } from './mentions.ts';

export interface MathRange {
  readonly start: number;
  readonly end: number;
  readonly source: string;
}

function codeEnd(text: string, at: number): number {
  let run = at;
  while (text[run] === '`') run += 1;
  const fence = text.slice(at, run);
  const close = text.indexOf(fence, run);
  return close < 0 ? run : close + fence.length;
}

/** Each formula in the text, in order; a mention's characters never start or end one. */
export function composerMathRanges(text: string): MathRange[] {
  if (!/[$\\]/.test(text)) return [];
  let masked = text;
  for (const { start, end } of collectComposerPromptInlineTokens(text)) {
    masked = masked.slice(0, start) + 'x'.repeat(end - start) + masked.slice(end);
  }
  const failed: TexFailures = { paren: -1, bracket: -1 };
  const ranges: MathRange[] = [];
  let at = 0;
  while (at < masked.length) {
    const ch = masked[at];
    if (ch === '`') {
      at = codeEnd(masked, at);
      continue;
    }
    let found: Formula | null = null;
    if (ch === '$') found = dollarFormula(masked, at, masked.length);
    else if (ch === '\\') {
      found = texFormula(masked, at, masked.length, failed);
      if (!found) {
        at += 2;
        continue;
      }
    }
    if (found) {
      ranges.push({ start: at, end: found.end, source: text.slice(at, found.end) });
      at = found.end;
      continue;
    }
    at += 1;
  }
  return ranges;
}
