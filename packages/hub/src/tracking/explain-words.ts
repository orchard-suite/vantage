/**
 * The words of an explanation (VAN-0014 point 7): three short parts, the
 * same on every card, simple enough for a five-year-old. What this is,
 * what you do, and what is left. The hub measures them, whoever wrote
 * them: an agent's is refused with what is wrong, and Sprout writes its
 * own again. This file imports nothing, so the app reads the labels too.
 */

export interface Plain {
  /** The context: what the work is, and why the reader would care. */
  readonly what: string;
  /** What the reader does, and where. */
  readonly do: string;
  /** What still has to happen after that, and who does it. */
  readonly left: string;
}

export const PLAIN_LABELS: Readonly<Record<keyof Plain, string>> = { what: 'What this is', do: 'What you do', left: 'What is left' };
const PARTS = Object.keys(PLAIN_LABELS) as (keyof Plain)[];

/** The most words a sentence holds. */
export const SENTENCE_WORDS = 15;
/** The most words a part holds. */
export const PART_WORDS = 35;
/** What each choice of a question adds to what the reader does. */
export const CHOICE_WORDS = 15;

/** Words of the hub's own that no reader knows, whatever the work. */
const INSIDE = /\b(steward|frontier|orphan|mover|criteri(?:on|a)|done when|delegate[ds]?|tenant|just-in-time|eligible|provision(?:ed|ing)?|remediat\w+|leverag\w+|utili[sz]\w+)\b/i;
/** Short forms everyone says as words. */
const COMMON = new Set(['USB', 'PDF', 'USA', 'FAQ', 'DVD', 'GPS']);

const words = (text: string): string[] => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
const sentences = (text: string): string[] => text.split(/(?<=[.!?])\s+/).filter(Boolean);

/** What keeps one run of words from being plain, each as a line its writer can act on. */
export function wordFaults(name: string, text: string, most = PART_WORDS, line = SENTENCE_WORDS): string[] {
  const n = words(text).length;
  const bare = text.replace(/https?:\/\/\S+/g, '');
  const key = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/.exec(bare)?.[0];
  const short = [...bare.replace(/\b[A-Z][A-Z0-9]{1,9}-\d+\b/g, '').matchAll(/\b[A-Z]{3,}\b/g)].find((m) => !COMMON.has(m[0]) && !/^\s*\(/.test(bare.slice(m.index + m[0].length)))?.[0];
  const inside = INSIDE.exec(bare)?.[0];
  const long = sentences(text).find((s) => words(s).length > line);
  return [
    ...(n > most ? [`"${name}" has ${n} words; ${most} at most`] : []),
    ...(long ? [`this sentence has ${words(long).length} words, and ${line} is the most: "${long}"`] : []),
    ...(key ? [`"${key}" is a key; say what the thing is`] : []),
    ...(short ? [`"${short}" is a short form; say what it does instead, or follow it with the plain words in brackets`] : []),
    ...(inside ? [`"${inside}" is an inside word; say it plainly`] : []),
    ...(/`/.test(text) ? ['code has no place in it; say what it does'] : []),
  ];
}

/** What keeps an explanation from being plain; none when it is. */
export const plainFaults = (p: Plain, choices = 0): string[] => PARTS.flatMap((k) => (p[k].trim() ? wordFaults(PLAIN_LABELS[k], p[k], PART_WORDS + (k === 'do' ? choices * CHOICE_WORDS : 0)) : [`"${PLAIN_LABELS[k]}" is empty`]));

const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** An explanation as its card keeps it: a line for each part, under its label. */
export const plainText = (p: Plain): string => PARTS.map((k) => `${PLAIN_LABELS[k]}: ${flat(p[k])}`).join('\n');

/** The parts of an explanation written as labeled lines, or nothing when one is missing. */
export function readPlain(text: string): Plain | undefined {
  const at = PARTS.map((k) => ({ k, i: text.search(new RegExp(`^\\s*${PLAIN_LABELS[k]}:`, 'im')) }));
  if (at.some((x, n) => x.i < 0 || (n > 0 && x.i <= at[n - 1]!.i))) return undefined;
  const part = (n: number): string => flat(text.slice(at[n]!.i, at[n + 1]?.i ?? text.length)).slice(PLAIN_LABELS[at[n]!.k].length + 1).trim();
  return { what: part(0), do: part(1), left: part(2) };
}

/** The shape and the limits, as every writer is told them. */
export const PLAIN_SHAPE = `three lines, each under its label: "${PLAIN_LABELS.what}: ..." (the thing, and why they would care), "${PLAIN_LABELS.do}: ..." (the act and where, or what each choice does), and "${PLAIN_LABELS.left}: ..." (what still has to happen after that, and who does it). Explain it like they are five: at most ${PART_WORDS} words a line and ${SENTENCE_WORDS} a sentence, no item keys, no short forms, no inside words, and nothing they do not need`;
