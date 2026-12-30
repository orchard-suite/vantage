/**
 * The items a commit names, in any common style (VAN-3059): a `Work:`
 * trailer, `#SW-12`, a bare `SW-12`, a forge's closing words before a key,
 * Jira's `SW-12 #done`, and Linear's `Part of SW-12`, read from the
 * commit's message, the pull or merge request that brought it in, and that
 * request's branch. A key counts only as a whole word: not inside a longer
 * word, and not followed by `-<digit>` as a version is. In a message keys
 * are upper case; a branch name is read in any case (`feature/sw-12-login`
 * names SW-12). The reader knows no kinds: the hub keeps only keys whose
 * code is one it has, so `SHA-256` costs nothing.
 *
 * A `Meets:` line says which lines of an item's Done when the commit meets
 * (VAN-3128): each as the key and the line's place, from 1 (`Meets: SW-12#2,
 * SW-12#3`), or `none`. Its keys count as named.
 *
 * A `Handoff:` line says what the next builder of the commit's items must
 * know (VAN-3211): its words to the end of their paragraph, read from the
 * commit's own message only. It talks about other work, so a key in it
 * names nothing: the commit did no work on that item.
 *
 * A `Feature:` line names the features the commit changes (VAN-3201), each
 * by its id in the repository's own list (`Feature: cart`) or its whole
 * key, or `none` when no feature fits. A word with a space in it names none.
 *
 * Closing words, as each forge documents them for closing issues:
 * GitHub's "Linking a pull request to an issue" (close, closes, closed,
 * fix, fixes, fixed, resolve, resolves, resolved) and GitLab's default
 * closing pattern (those, and implement, implements, implemented, and
 * closing, fixing, resolving, implementing).
 */
import { WORK_KEY } from '../../batch.ts';

/** What a commit names: every key, and the keys it says are done. */
export interface NamedKeys {
  /** Every item key named, once each, in the order first named. */
  readonly work: string[];
  /** The keys a closing word or a `#done` names, a subset of `work`. */
  readonly closes: string[];
  /** The Done when lines a `Meets:` line names, each as `KEY#n` (VAN-3128). */
  readonly meets: string[];
  /** The features a `Feature:` line names, as written: an id, a whole key, or `none` (VAN-3201). */
  readonly features: string[];
  /** What a `Handoff:` line leaves for the next builder (VAN-3211), on one line, cut to `HANDOFF_MAX`. */
  readonly handoff?: string;
}

/** Where a commit's keys may be written. */
export interface KeySources {
  readonly message: string;
  /** The pull or merge requests that brought the commit in. */
  readonly pulls?: readonly { readonly title: string; readonly body: string; readonly branch: string }[];
}

const KEY = '[A-Z][A-Z0-9]{1,11}-\\d{1,9}';
const CLOSING = 'close[sd]?|closing|fix(?:e[sd])?|fixing|resolve[sd]?|resolving|implement(?:s|ed|ing)?';
// A closing word, an optional colon, then one key or a list of them joined by commas and "and".
const LIST = `#?${KEY}(?:\\s*(?:,|\\band\\b|,\\s*and\\b)\\s*#?${KEY})*`;
// Matched in any case so "Fixes" and "FIXES" read alike; only its upper case keys are kept after.
const CLOSES = new RegExp(`(?<![A-Za-z0-9_])(?:${CLOSING})\\b:?\\s+(${LIST})`, 'gi');
const DONE = new RegExp(`(${KEY})\\s+#(?:done|close[d]?|resolve[d]?|fix(?:ed)?)\\b`, 'g');
const WORD = new RegExp(`(?<![A-Za-z0-9_-])${KEY}(?![A-Za-z0-9_]|-\\d)`, 'g');
// A branch joins words with hyphens, so a key there may follow one: `user-sw-12-login`.
const IN_BRANCH = new RegExp(`(?<![A-Za-z0-9_])${KEY}(?![A-Za-z0-9_]|-\\d)`, 'gi');

// A Meets line: its key at the start of a line, then the lines it names, read up to the end of the line.
const MEETS_LINE = /^meets:[ \t]*(.*)$/gim;
const MEETS_ONE = new RegExp(`^#?(${KEY})#(\\d{1,3})$`);

// A Feature line: ids or keys joined by commas.
const FEATURE_LINE = /^features?:[ \t]*(\S.*)$/gim;
const FEATURE_ONE = /^[a-z0-9][a-z0-9._/-]{0,199}$/i;

// A Handoff line: its words, and the lines after it up to a blank line, the next trailer, or a line that closes an item.
const HANDOFF_LINE = new RegExp(`^handoff:[ \\t]*(.+(?:\\n(?![ \\t]*\\n)(?![A-Za-z][A-Za-z-]*:[ \\t])(?!(?:${CLOSING})[ \\t]+#?${KEY}).+)*)`, 'im');
/** The longest handoff a commit carries: a run's handoff is as long. */
export const HANDOFF_MAX = 400;

const MAX = 50;

function keysIn(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map((m) => m[0].toUpperCase()).filter((k) => WORK_KEY.test(k));
}

/** The keys a commit names, from its message and the requests that brought it in. */
export function namedKeys(src: KeySources): NamedKeys {
  const work: string[] = [];
  const closes: string[] = [];
  const meets: string[] = [];
  const features: string[] = [];
  const add = (list: string[], keys: readonly string[]): void => {
    for (const k of keys) if (!list.includes(k) && list.length < MAX) list.push(k);
  };
  const read = (text: string): void => {
    const t = text.replace(/\r\n/g, '\n').replace(HANDOFF_LINE, '');
    add(work, keysIn(t, WORD));
    for (const m of t.matchAll(CLOSES)) {
      const keys = keysIn(m[1]!, WORD);
      add(work, keys);
      add(closes, keys);
    }
    for (const m of t.matchAll(DONE)) add(closes, [m[1]!]);
    for (const m of t.matchAll(MEETS_LINE)) {
      for (const part of m[1]!.split(/[\s,]+/)) {
        const one = MEETS_ONE.exec(part);
        if (!one || !WORK_KEY.test(one[1]!) || Number(one[2]) < 1) continue;
        add(work, [one[1]!]);
        add(meets, [`${one[1]}#${Number(one[2])}`]);
      }
    }
    for (const m of t.matchAll(FEATURE_LINE)) add(features, m[1]!.split(',').map((x) => x.trim()).filter((x) => FEATURE_ONE.test(x)));
  };
  read(src.message);
  for (const p of src.pulls ?? []) {
    read(p.title);
    read(p.body);
    add(work, keysIn(p.branch.replace(/[/_]/g, ' '), IN_BRANCH));
  }
  const handoff = HANDOFF_LINE.exec(src.message.replace(/\r\n/g, '\n'))?.[1]?.replace(/\s+/g, ' ').trim().slice(0, HANDOFF_MAX);
  return { work, closes: closes.filter((k) => work.includes(k)), meets, features, ...(handoff && work.length ? { handoff } : {}) };
}
