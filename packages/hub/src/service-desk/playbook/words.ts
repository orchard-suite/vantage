/** The lengths of time and the short lists a Playbook answer is made of, and how each reads. */

const HOUR_MS = 3_600_000;

/** How long the line about a change may be, and its reason. */
export const NEWS_MAX = { line: 160, why: 200 } as const;

/** A length of working time: hours (`4h`) or working days (`2d`). */
export type Length = `${number}${'h' | 'd'}`;

const PARTS = /^(\d+(?:\.\d+)?)(h|d)$/;

const split = (v: string): { readonly n: number; readonly day: boolean } => {
  const m = PARTS.exec(v);
  if (!m) throw new Error(`${v} is no length of working time`);
  return { n: Number(m[1]), day: m[2] === 'd' };
};

/** A length in milliseconds of working time, where a day has this many hours. */
export const lengthMs = (v: string, dayHours: number): number => {
  const { n, day } = split(v);
  return n * (day ? dayHours : 1) * HOUR_MS;
};

/** Whether a length in hours is the shorter; a working day is longer than any length in hours asked here. */
export const soonerHours = (a: string, b: string): boolean => {
  const [x, y] = [split(a), split(b)];
  return y.day || (!x.day && x.n < y.n);
};

/** A length as a person reads it: 4 hours, 1 working day. */
export const lengthText = (v: string): string => {
  const { n, day } = split(v);
  return `${n} ${day ? 'working day' : 'hour'}${n === 1 ? '' : 's'}`;
};

export const lengths = (...v: readonly Length[]): readonly { readonly value: string; readonly label: string }[] => v.map((value) => ({ value, label: lengthText(value) }));

/** Words in a row, the last joined by `and`, `or`, or `or when`. */
export const listed = (words: readonly string[], join: 'and' | 'or' | 'or when' = 'and'): string => (words.length < 2 ? (words[0] ?? '') : words.length === 2 ? `${words[0]} ${join} ${words[1]}` : `${words.slice(0, -1).join(', ')}, ${join} ${words.at(-1)}`);

/** A time of day as a clock reads it: 8:00 AM. */
export const clockText = (v: string): string => {
  const [h, m] = v.split(':').map(Number) as [number, number];
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

const DAY_WORD = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
/** A day by its name in the year: January 1. */
export const dateText = (day: string): string => DAY_WORD.format(new Date(`${day}T12:00:00Z`));
