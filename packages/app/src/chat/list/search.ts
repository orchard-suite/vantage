// upstream: t3code sidebar.search@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * Finding conversations in the list, from T3's thread search: titles that
 * hold every word come first, best matched first, then the conversations
 * the hub found by what was said in them, in the order it found them. The
 * words are marked where they match, ignoring case and accents.
 */
export interface SearchRange {
  readonly start: number;
  readonly end: number;
}

export interface SearchTextPart {
  readonly text: string;
  readonly highlighted: boolean;
  readonly start: number;
}

// Each character folds alone, so a folded text keeps the places of the text it came from.
const foldChar = (ch: string): string => {
  const bare = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return bare.length === 1 ? bare.toLowerCase() : ch.toLowerCase().length === 1 ? ch.toLowerCase() : ch;
};

/** `text` with case and accents gone, one character for each of the text's. */
export function foldText(text: string): string {
  return Array.from(text, (ch) => (ch.length === 1 ? foldChar(ch) : ch)).join('');
}

/** The words of a query, folded, with doubled spaces gone; none when there is nothing to match. */
export function searchTokens(query: string): string[] {
  return foldText(query.trim())
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

const WORD = /[\p{L}\p{N}]/u;
const startsWord = (text: string, at: number): boolean => at === 0 || !WORD.test(text[at - 1]!);

/** The places in `text` that hold a word of the query, merged where they touch. */
export function findSearchTokenRanges(text: string, query: string): SearchRange[] {
  const tokens = searchTokens(query);
  if (tokens.length === 0) return [];
  const folded = foldText(text);
  const ranges: SearchRange[] = [];
  for (const token of tokens) {
    for (let at = folded.indexOf(token); at !== -1; at = folded.indexOf(token, at + token.length)) ranges.push({ start: at, end: at + token.length });
  }
  ranges.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: SearchRange[] = [];
  for (const r of ranges) {
    const last = merged.at(-1);
    if (last && r.start <= last.end) merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, r.end) };
    else merged.push(r);
  }
  return merged;
}

/** `text` cut into plain and highlighted parts at sorted, non-overlapping `ranges`. */
export function splitSearchText(text: string, ranges: ReadonlyArray<SearchRange>): SearchTextPart[] {
  const parts: SearchTextPart[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start > cursor) parts.push({ text: text.slice(cursor, range.start), highlighted: false, start: cursor });
    parts.push({ text: text.slice(range.start, range.end), highlighted: true, start: range.start });
    cursor = range.end;
  }
  if (cursor < text.length || parts.length === 0) parts.push({ text: text.slice(cursor), highlighted: false, start: cursor });
  return parts;
}

/** How well a title matches: the whole query at its start, then each word where a word starts, then anywhere; none when a word is missing. */
export function scoreTitle(title: string, tokens: readonly string[]): number | null {
  if (tokens.length === 0) return null;
  const folded = foldText(title);
  let score = folded.startsWith(tokens.join(' ')) ? 4 : 0;
  for (const token of tokens) {
    const at = folded.indexOf(token);
    if (at === -1) return null;
    let wordAt = at;
    while (wordAt !== -1 && !startsWord(folded, wordAt)) wordAt = folded.indexOf(token, wordAt + 1);
    score += wordAt !== -1 ? 2 : 1;
  }
  return score;
}

export interface Searchable {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: string;
  readonly mark?: { readonly tag?: string; readonly key: string } | undefined;
}

/** The title matches, best first and then the newest, and the conversations listed only for their words, in the hub's order. */
export function searchList<T extends Searchable>(conversations: readonly T[], query: string, contentMatchIds: readonly string[] = []): { readonly titleMatches: T[]; readonly contentMatches: T[] } {
  const tokens = searchTokens(query);
  if (tokens.length === 0) return { titleMatches: [], contentMatches: [] };
  const titleMatches = conversations
    .flatMap((c) => {
      // Its title first, then what its mark says beside it: the job and the item's key.
      const score = scoreTitle(c.title, tokens) ?? (c.mark ? scoreTitle([c.title, c.mark.tag, c.mark.key].filter(Boolean).join(' '), tokens) : null);
      return score === null ? [] : [{ c, score, at: Date.parse(c.updatedAt) || 0 }];
    })
    .sort((a, b) => b.score - a.score || b.at - a.at)
    .map(({ c }) => c);
  const listed = new Set(titleMatches.map((c) => c.id));
  const byId = new Map(conversations.map((c) => [c.id, c]));
  const contentMatches = contentMatchIds.flatMap((id) => {
    const c = byId.get(id);
    return c && !listed.has(id) ? [c] : [];
  });
  return { titleMatches, contentMatches };
}
