/**
 * Why an agent's call was refused, as the load ledger counts it: the first
 * clause of the refusal's first line, with what names one thing (an
 * address, a key, a quoted value, a number) put as a placeholder, so every
 * refusal of one kind counts as one reason whatever it named.
 */

/** The longest reason kept. */
const REASON_MAX = 160;

const STEPS: readonly [RegExp, string][] = [
  [/^\d{3}: /, ''],
  [/https?:\/\/\S+/g, '<url>'],
  [/`[^`]*`/g, '<x>'],
  [/"[^"]*"/g, '<x>'],
  [/\b[\w.~-]+(?:\/[\w.#:~@-]+)+/g, '<address>'],
  [/\b[A-Z][A-Z0-9]*-\d+\b/g, '<key>'],
  [/\b\d+(?:\.\d+)?\b/g, '<n>'],
  [/\s+/g, ' '],
];

/** A refusal's reason: its first clause, each name in it a placeholder. */
export function reasonOf(refusal: string): string {
  let s = refusal.split('\n')[0] ?? '';
  for (const [re, to] of STEPS) s = s.replace(re, to);
  const clause = s.split(/; |\. /)[0]!.trim();
  return (clause || 'no reason given').slice(0, REASON_MAX);
}
