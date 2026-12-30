/**
 * The marks Sprout puts after a fact: `[^the exact words]`, which say what
 * a tool answered that the fact rests on. They are for the hub, never for a
 * reader: this takes each out of the words as they arrive and keeps where
 * it stood and what it said, so every reader of the words (the chat, a
 * copy, a search, a transcript, the journal) finds words alone. Which marks
 * hold is settled once the turn ends (sources.ts).
 *
 * Words arrive in pieces that break anywhere, so what a piece leaves open
 * is held to the next. In code nothing is a mark.
 */

/** A mark, by how many characters of the piece's own words stand before it. */
export interface Mark {
  readonly at: number;
  readonly says: string;
}

/** What a piece left open: the block it is in, the text held back, the ticks of the code it is inside, and the ticks it ended on. */
export interface MarkState {
  readonly turn: string;
  readonly block: number;
  readonly held: string;
  readonly code: number;
  readonly run: number;
  /** A mark took the space before it: it comes back before a word. */
  readonly space?: true;
  /** The piece ended its line: a second line end closes the paragraph. */
  readonly line?: true;
}

export interface Cleaned {
  readonly text: string;
  readonly marks: readonly Mark[];
  /** What is held to the next piece; none when nothing is open. */
  readonly state: MarkState | null;
}

/** The longest words a mark may hold: past it, it is prose that opens like one. */
export const MARK_MAX = 300;
/** Fewer characters than this could be anywhere; a footnote's number is one. */
export const MARK_MIN = 4;
const OPEN = '[^';

/** One more piece of a block's words, with its marks taken out. */
export function takeMarks(was: MarkState | null, turn: string, block: number, delta: string): Cleaned {
  const same = was && was.turn === turn && was.block === block ? was : undefined;
  let code = same?.code ?? 0;
  let run = same?.run ?? 0;
  let space = same?.space ?? false;
  const src = (same?.held ?? '') + delta;
  const marks: Mark[] = [];
  let text = '';
  let i = 0;
  const left = (held: string): MarkState => ({ turn, block, held, code, run, ...(space ? { space: true as const } : {}), ...((text ? text.endsWith('\n') : same?.line) ? { line: true as const } : {}) });
  const say = (s: string): void => {
    if (space && /^[\p{L}\p{N}(*_`]/u.test(s)) text += ' ';
    space = false;
    text += s;
  };
  while (i < src.length) {
    const c = src[i]!;
    if (c === '`') {
      run++;
      say(c);
      i++;
      continue;
    }
    if (run > 0) {
      // A run of ticks opens code, and one as long closes it; a fence is closed by one at least as long.
      code = code === 0 ? run : run === code || (code >= 3 && run > code) ? 0 : code;
      run = 0;
    }
    // Ticks that close nothing open no code past their paragraph.
    if (c === '\n' && code > 0 && code < 3 && ((text ? text.endsWith('\n') : same?.line) || src[i + 1] === '\n')) code = 0;
    if (code === 0) {
      const from = c === ' ' && src[i + 1] === '[' ? i + 1 : i;
      const rest = src.slice(from, from + 2);
      if ((c === ' ' && i === src.length - 1) || (rest.length < 2 && OPEN.startsWith(rest) && rest !== '')) return { text, marks, state: left(src.slice(i)) };
      if (rest === OPEN) {
        const end = src.indexOf(']', from);
        const line = src.indexOf('\n', from);
        const open = end < 0 && line < 0 && src.length - from <= MARK_MAX;
        if (open) return { text, marks, state: left(src.slice(i)) };
        const says = end < 0 || (line >= 0 && line < end) ? '' : src.slice(from + 2, end).trim();
        if (says.length >= MARK_MIN && says.length <= MARK_MAX) {
          marks.push({ at: text.length, says });
          space ||= from > i;
          i = end + 1;
          continue;
        }
      }
    }
    say(c);
    i++;
  }
  return { text, marks, state: code || run || space ? left('') : null };
}

/** What a block that ended still held, as the words it is; a mark that never closed is dropped. */
export const leftOpen = (state: MarkState): string => (state.held.trimStart().startsWith(OPEN) || state.held === ' ' ? '' : state.held);

/** Words with something written at each mark: the last mark first, so every place still holds. */
export function atMarks<M extends Mark>(text: string, marks: readonly M[], as: (mark: M) => string): string {
  return [...marks].reverse().sort((a, b) => b.at - a.at).reduce((s, m) => s.slice(0, m.at) + as(m) + s.slice(m.at), text);
}
