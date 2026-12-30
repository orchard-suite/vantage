/**
 * The blanks in a prompt (VAN-5099): a name in double braces, such as
 * `{{Person}}`, that the reader fills in before the prompt is sent. What
 * follows a colon says how it is asked:
 *
 * - `{{Project}}`: words.
 * - `{{Project: its name or number}}`: words, with a hint.
 * - `{{Period: last week | last month}}`: one of these choices.
 * - `{{Person: person}}`: words, offering the people the hub knows.
 *
 * A name used twice is one blank, asked once, however its letters are cased.
 * Braces around anything but a name stay as they are written, and a
 * backslash before a blank writes its braces out.
 *
 * Runs in a browser too.
 */

/** The most characters one blank takes. */
export const BLANK_MAX_CHARS = 500;

export interface PromptBlank {
  /** What its uses share. */
  readonly key: string;
  /** Its name, as a reader is asked for it. */
  readonly name: string;
  readonly asks: 'words' | 'person' | 'choice';
  readonly hint?: string;
  /** For `choice`: what can be picked. */
  readonly choices: readonly string[];
}

/** A run of the prompt's own words, or a place a blank stands. */
export type PromptPart = { readonly text: string } | { readonly blank: PromptBlank; readonly raw: string };

const BLANK = /\\?\{\{[^\S\n]*(\p{L}[\p{L}\p{M}\p{N} _'’-]{0,59})(?::([^{}\n]{0,400}))?\}\}/gu;

const capital = (s: string): string => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase());

function readBlank(written: string, says: string): PromptBlank {
  const name = capital(written.replace(/[\s_]+/g, ' ').trim());
  const hint = says.trim();
  const choices = [...new Set(hint.split('|').map((c) => c.trim()).filter(Boolean))];
  const base = { key: name.toLowerCase(), name };
  if (hint.includes('|') && choices.length > 1) return { ...base, asks: 'choice', choices };
  if (hint.toLowerCase() === 'person') return { ...base, asks: 'person', choices: [] };
  return { ...base, asks: 'words', choices: [], ...(choices.length ? { hint: capital(choices.join(' ')) } : {}) };
}

/** The prompt cut where its blanks stand. Every use of a name reads as the first one that says how to ask. */
export function promptParts(words: string): readonly PromptPart[] {
  const parts: PromptPart[] = [];
  const said = new Map<string, PromptBlank>();
  let from = 0;
  let text = '';
  for (const m of words.matchAll(BLANK)) {
    text += words.slice(from, m.index);
    from = m.index + m[0].length;
    if (m[0].startsWith('\\')) {
      text += m[0].slice(1);
      continue;
    }
    const blank = readBlank(m[1]!, m[2] ?? '');
    const first = said.get(blank.key);
    if (!first || (first.asks === 'words' && !first.hint)) said.set(blank.key, first ? { ...blank, name: first.name } : blank);
    if (text) parts.push({ text });
    text = '';
    parts.push({ blank, raw: m[0] });
  }
  text += words.slice(from);
  if (text) parts.push({ text });
  return parts.map((p) => ('text' in p ? p : { ...p, blank: said.get(p.blank.key)! }));
}

/** The prompt's blanks, each once, in the order a reader meets them. */
export const promptBlanks = (parts: readonly PromptPart[]): readonly PromptBlank[] => [...new Map(parts.flatMap((p) => ('text' in p ? [] : [[p.blank.key, p.blank] as const]))).values()];

/** The prompt as words: each blank as `fill` writes it, what it writes never read for blanks of its own. */
export const promptText = (parts: readonly PromptPart[], fill: (blank: PromptBlank) => string): string => parts.map((p) => ('text' in p ? p.text : fill(p.blank))).join('');

/** Words that are meant as they stand, written so a prompt that holds them has no blank in them. */
export const withoutBlanks = (words: string): string => words.replace(BLANK, (m) => `\\${m}`);
