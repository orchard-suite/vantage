// upstream: t3code markdown.render@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * Which parts of an answer are math. A model writes a formula four ways:
 * `$x$` and `\(x\)` in a line, `$$x$$` and `\[x\]` set apart. The same
 * marks also write money (`$5 and $10`), shell variables (`$HOME,$PATH`),
 * and citations (`\[1\]`), so a formula is only what closes the way a
 * formula closes: the rules below are the ones T3 Code's chat reads math by,
 * written for this parser. A formula still being written is its source
 * until its last mark arrives.
 */
import type { Element } from 'hast';
import type MarkdownIt from 'markdown-it';
import type StateBlock from 'markdown-it/lib/rules_block/state_block.mjs';
import type StateInline from 'markdown-it/lib/rules_inline/state_inline.mjs';

export interface Formula {
  /** The TeX between the marks. */
  readonly tex: string;
  /** Set apart on lines of its own, not in the run of the words. */
  readonly display: boolean;
  /** Where the source goes on, past the closing mark. */
  readonly end: number;
}

const isDigit = (ch: string | undefined): boolean => ch !== undefined && ch >= '0' && ch <= '9';

/**
 * The formula a `$` at `pos` opens. One dollar opens a formula on its line;
 * two or more open one that may run over lines. Money and shell variables
 * fail on how they close: a space before the closing dollar, a digit after
 * it, or a comma before it with a name after.
 */
export function dollarFormula(src: string, pos: number, max: number): Formula | null {
  if (src[pos - 1] === '$') return null;
  let open = pos;
  while (open < max && src[open] === '$') open += 1;
  const size = open - pos;
  const first = src[open];
  if (open >= max || first === '\n') return null;
  const openSpace = first === ' ' || first === '\t' || first === ',';
  if (size === 1 && openSpace) return null;
  let slashes = 0;
  for (let at = open; at < max; at += 1) {
    const ch = src[at];
    // Code is never math, and neither is a web address.
    if (ch === '`' || (ch === '\n' && size === 1)) return null;
    if (ch === '/' && src[at - 1] === '/' && src[at - 2] === ':') return null;
    if (ch === '\\') {
      slashes += 1;
      continue;
    }
    const escaped = slashes % 2 === 1;
    slashes = 0;
    if (ch !== '$' || escaped) continue;
    let close = at;
    while (close < max && src[close] === '$') close += 1;
    if (close - at !== size) {
      at = close - 1;
      continue;
    }
    const before = src[at - 1];
    const after = close < max ? src[close] : undefined;
    if (before === '\n' || isDigit(after)) return null;
    if (before === ',' && !openSpace && after !== undefined && !/[ \t\n.,;:)\]}]/.test(after)) return null;
    const closeSpace = before === ' ' || before === '\t' || (before === ',' && openSpace);
    if (openSpace !== closeSpace) return null;
    const tex = src.slice(open, at).trim();
    return tex ? { tex, display: size > 1, end: close } : null;
  }
  return null;
}

/** Where a `\(` or a `\[` was last found to have no close: an opener before it has none either. */
export interface TexFailures {
  paren: number;
  bracket: number;
}

/**
 * The formula a `\(` or `\[` at `pos` opens. `\[1\]` and `\[2, 3\]` are
 * citations: square brackets need more than numbers between them.
 */
export function texFormula(src: string, pos: number, max: number, failed: TexFailures): Formula | null {
  const opener = src[pos + 1];
  if (pos + 1 >= max || (opener !== '(' && opener !== '[')) return null;
  const kind = opener === '(' ? 'paren' : 'bracket';
  if (failed[kind] > pos) return null;
  const closer = opener === '(' ? ')' : ']';
  let substantive = false;
  for (let at = pos + 2; at < max; at += 1) {
    const ch = src[at] ?? '';
    if (ch === '`') {
      failed[kind] = at;
      return null;
    }
    if (ch === '\\') {
      const next = at + 1 < max ? src[at + 1] : undefined;
      if (next === closer) {
        const tex = src.slice(pos + 2, at).trim();
        if (!tex || (kind === 'bracket' && !substantive)) return null;
        return { tex, display: kind === 'bracket', end: at + 2 };
      }
      // `\\` is TeX's line break: the mark after it closes nothing.
      if (next === '\\') at += 1;
      continue;
    }
    if (!/[ ,\n0-9]/.test(ch)) substantive = true;
  }
  failed[kind] = max;
  return null;
}

const texFailures = new WeakMap<StateInline, TexFailures>();

/** The row a table's cells are being found in, and the formulas found in it. */
let probe: { readonly source: string; readonly ranges: [start: number, end: number][] } | null = null;

function mathInline(state: StateInline, silent: boolean): boolean {
  const ch = state.src[state.pos];
  let found: Formula | null = null;
  if (ch === '$') {
    found = dollarFormula(state.src, state.pos, state.posMax);
  } else if (ch === '\\') {
    let failed = texFailures.get(state);
    if (!failed) {
      failed = { paren: 0, bracket: 0 };
      texFailures.set(state, failed);
    }
    found = texFormula(state.src, state.pos, state.posMax, failed);
  }
  if (!found) return false;
  if (!silent) {
    if (probe?.source === state.src) probe.ranges.push([state.pos, found.end]);
    state.push(found.display ? 'math_display' : 'math_inline', 'math', 0).content = found.tex;
  }
  state.pos = found.end;
  return true;
}

/** The end of the content on a line that closes a `$$` block: `null` when nothing closes it, `'trailing'` when words follow the close, which is no block at all. */
function dollarClose(line: string, size: number): number | 'trailing' | null {
  let slashes = 0;
  for (let at = 0; at < line.length; at += 1) {
    const ch = line[at];
    if (ch === '\\') {
      slashes += 1;
      continue;
    }
    const escaped = slashes % 2 === 1;
    slashes = 0;
    if (ch !== '$' || escaped) continue;
    let close = at;
    while (line[close] === '$') close += 1;
    if (close - at >= size) return /^[ \t]*$/.test(line.slice(close)) ? at : 'trailing';
    at = close - 1;
  }
  return null;
}

/** Where a `\[` block ran to the end of its container with no `\]`: a later one in the same lines closes no sooner. */
const unclosedTex = new WeakMap<StateBlock, { readonly from: number; readonly endLine: number; readonly blkIndent: number }>();

/** The lines of a block of math from `startLine`, and the line it ends on; `null` when it is not one, or not closed yet. */
function blockFormula(state: StateBlock, startLine: number, endLine: number): { readonly tex: string; readonly last: number } | null {
  if ((state.sCount[startLine] ?? 0) - state.blkIndent >= 4) return null;
  const start = (state.bMarks[startLine] ?? 0) + (state.tShift[startLine] ?? 0);
  const max = state.eMarks[startLine] ?? 0;
  const indent = state.sCount[startLine] ?? 0;
  // A line that is not part of the container the block opened in ends it unclosed.
  const outside = (line: number): boolean => (state.bMarks[line] ?? 0) + (state.tShift[line] ?? 0) < (state.eMarks[line] ?? 0) && (state.sCount[line] ?? 0) < state.blkIndent;
  const lines: string[] = [];
  let line = startLine;

  if (state.src.startsWith('\\[', start)) {
    if (!/^[ \t]*$/.test(state.src.slice(start + 2, max))) return null;
    const known = unclosedTex.get(state);
    if (known && known.endLine === endLine && known.blkIndent === state.blkIndent && startLine >= known.from) return null;
    for (;;) {
      line += 1;
      if (line >= endLine) {
        unclosedTex.set(state, { from: startLine, endLine, blkIndent: state.blkIndent });
        return null;
      }
      if (outside(line)) return null;
      const text = state.getLines(line, line + 1, indent, false);
      const close = /\\\][ \t]*$/.exec(text);
      if (close) {
        lines.push(text.slice(0, close.index));
        break;
      }
      lines.push(text);
    }
  } else {
    let open = start;
    while (open < max && state.src[open] === '$') open += 1;
    const size = open - start;
    if (size < 2) return null;
    // The formula may begin on the line that opens the block, and end on the line that closes it.
    let text = state.src.slice(open, max);
    for (;;) {
      const close = dollarClose(text, size);
      if (close === 'trailing') return null;
      if (close !== null) {
        lines.push(text.slice(0, close));
        break;
      }
      lines.push(text);
      line += 1;
      if (line >= endLine || outside(line)) return null;
      text = state.getLines(line, line + 1, indent, false);
    }
  }
  const tex = lines.join('\n').trim();
  return tex ? { tex, last: line } : null;
}

function mathBlock(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  const found = blockFormula(state, startLine, endLine);
  if (!found) return false;
  if (silent) return true;
  const token = state.push('math_block', 'math', 0);
  token.block = true;
  token.content = found.tex;
  token.map = [startLine, found.last + 1];
  state.line = found.last + 1;
  return true;
}

type BlockRule = (state: StateBlock, startLine: number, endLine: number, silent: boolean) => boolean;

/** Stands in for a pipe inside a formula while a table's row is cut into cells. */
const HELD_PIPE = '';

/** A table's row with the pipes inside its formulas held, or `null` when it has none to hold. */
function heldRow(md: MarkdownIt, row: string): string | null {
  if (!row.includes('|') || !/\$|\\[([]/.test(row)) return null;
  const found: [number, number][] = [];
  probe = { source: row, ranges: found };
  try {
    // The whole row is read as one run of words, so code, a link's address, and an escape are told from math as they are anywhere.
    md.inline.parse(row, md, {}, []);
  } finally {
    probe = null;
  }
  let held = row;
  for (const [start, end] of found) {
    const formula = row.slice(start, end);
    if (formula.includes('|')) held = held.slice(0, start) + formula.replaceAll('|', HELD_PIPE) + held.slice(end);
  }
  return held === row ? null : held;
}

/** The parser's rule of that name: the one its chain lacks once the name is switched off. */
function blockRule(md: MarkdownIt, name: string): BlockRule {
  const all = md.block.ruler.getRules('');
  md.block.ruler.disable(name);
  const rest = new Set(md.block.ruler.getRules(''));
  md.block.ruler.enable(name);
  const rule = all.find((candidate) => !rest.has(candidate));
  if (!rule) throw new Error(`the Markdown parser has no block rule named ${name}`);
  return rule;
}

/** The table rule, reading `|x|` inside a formula as part of the formula and not as the edge of a cell. */
function tableAroundMath(md: MarkdownIt, table: BlockRule): BlockRule {
  return (state, startLine, endLine, silent) => {
    const { src } = state;
    const ruler = src[(state.bMarks[startLine + 1] ?? 0) + (state.tShift[startLine + 1] ?? 0)];
    // Only a line over a row of dashes can head a table.
    if (startLine + 2 > endLine || (ruler !== '|' && ruler !== '-' && ruler !== ':') || src.includes(HELD_PIPE)) return table(state, startLine, endLine, silent);
    const parts: string[] = [];
    let from = 0;
    for (let line = startLine; line < endLine && !state.isEmpty(line); line += 1) {
      const start = (state.bMarks[line] ?? 0) + (state.tShift[line] ?? 0);
      const end = state.eMarks[line] ?? start;
      const held = heldRow(md, src.slice(start, end));
      if (held === null) continue;
      parts.push(src.slice(from, start), held);
      from = end;
    }
    if (parts.length === 0) return table(state, startLine, endLine, silent);
    const before = state.tokens.length;
    state.src = parts.join('') + src.slice(from);
    try {
      return table(state, startLine, endLine, silent);
    } finally {
      state.src = src;
      for (const token of state.tokens.slice(before)) if (token.type === 'inline') token.content = token.content.replaceAll(HELD_PIPE, '|');
    }
  };
}

/** Teaches the parser math: formulas in a line, blocks of math, and tables whose formulas hold pipes. */
export function markdownMath(md: MarkdownIt): void {
  // Before the escape rule, which would read `\(` as a plain bracket.
  md.inline.ruler.before('escape', 'math', mathInline);
  md.block.ruler.before('fence', 'math_block', mathBlock, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  md.block.ruler.at('table', tableAroundMath(md, blockRule(md, 'table')), { alt: ['paragraph', 'reference'] });
}

/** A ```` ```math ```` fence that is closed: the last of its lines is a fence of its own mark, as long as the one that opened it. */
export function isClosedMathFence(info: string, markup: string, lastLine: string): boolean {
  if (info.trim().split(/\s+/)[0] !== 'math') return false;
  const close = /^[ \t>]*(`{3,}|~{3,})[ \t]*$/.exec(lastLine)?.[1];
  return close !== undefined && close[0] === markup[0] && close.length >= markup.length;
}

// A formula wider than its block scrolls, with room for the strokes that reach past its box; in a table it keeps its width and the table scrolls.
const MATH_SCROLL = ['max-w-full', 'overflow-x-auto', 'overflow-y-hidden', 'px-0.5', 'py-0.75', 'in-[.chat-markdown-table-container]:max-w-none', 'in-[.chat-markdown-table-container]:overflow-visible'];

/** The formula as its source: what a copy puts on the clipboard, and what the page shows until the formula is drawn. */
export const mathSource = (tex: string, display: boolean): string => (display ? `\\[\n${tex}\n\\]\n\n` : `\\(${tex}\\)`);

/** The element a formula draws in. Its source rides along, so a copy of any part of the formula copies the whole of it. */
export function mathElement(tex: string, display: boolean): Element {
  return {
    type: 'element',
    tagName: 'span',
    properties: display
      ? { className: ['chat-markdown-math-display', 'block', ...MATH_SCROLL], dataMarkdownMath: 'display', dataMarkdownCopy: mathSource(tex, true) }
      : // A direction handed down from right-to-left words would misplace the formula's strokes.
        { className: ['inline-block', 'align-middle', ...MATH_SCROLL], dir: 'ltr', dataMarkdownMath: 'inline', dataMarkdownCopy: mathSource(tex, false) },
    children: [{ type: 'text', value: tex }],
  };
}
