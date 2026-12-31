/**
 * One scale of agent time for every kind on the agent path (VAN-3174): a
 * size is the band that holds the work's estimate, in minutes of agent
 * work without its waits. Work over six hours is no size: it is split
 * into parts. People work keeps the sizes its kind names, set by its owner.
 */
import type { KindLabel } from '@vantage/model';
import { badRequest } from '../http.ts';

/** Each size and the minutes it holds, from (inclusive) to (exclusive); each about three times the one before. */
export const SIZE_BANDS = [
  { size: 'XS', from: 0, to: 5 },
  { size: 'S', from: 5, to: 15 },
  { size: 'M', from: 15, to: 45 },
  { size: 'L', from: 45, to: 120 },
  { size: 'XL', from: 120, to: 360 },
] as const;

export type Size = (typeof SIZE_BANDS)[number]['size'];

export const SIZES: readonly Size[] = SIZE_BANDS.map((b) => b.size);

/** The most agent minutes one item may take; more is split into parts. */
export const SPLIT_MINUTES = 360;

/** The size label every kind on the scale carries. */
export const SIZE_LABEL: KindLabel = { name: 'size', type: 'choice', title: 'Size', choices: [...SIZES] };

/** The old words for sizes, read once into the scale. */
export const OLD_SIZES: Readonly<Record<string, Size>> = { small: 'S', medium: 'M', large: 'L' };

/** Whether a kind with this shipped root sizes its items on the scale: work and roadmap kinds, except people work. */
export const scaledRoot = (root: string | undefined, peopleWork: boolean): boolean => (root === 'work-item' || root === 'roadmap-item') && !peopleWork;

/** A kind's labels with the scale's size label in the place its own size held, or last when it had none. */
export const withScale = (labels: readonly KindLabel[]): KindLabel[] =>
  labels.some((l) => l.name === 'size') ? labels.map((l) => (l.name === 'size' ? SIZE_LABEL : l)) : [...labels, SIZE_LABEL];

const isSize = (s: string): s is Size => (SIZES as readonly string[]).includes(s);

/** The band of an estimate in minutes; refused past SPLIT_MINUTES, since that work is split. */
export function bandOf(minutes: number): Size {
  if (!Number.isFinite(minutes) || minutes <= 0) throw badRequest(`an estimate is a number of agent minutes above 0; ${minutes} is not one`);
  if (minutes > SPLIT_MINUTES) throw badRequest(splitText(minutes));
  return SIZE_BANDS.find((b) => minutes < b.to)?.size ?? 'XL';
}

/** Why an estimate past six hours is no size. */
export const splitText = (minutes: number): string =>
  `an estimate of ${Math.round(minutes)} agent minutes is over 6 hours, so it is not a size: split the item into parts of 6 hours or less, each with its own estimate (VAN-3174)`;

/** The middle of a size's band in minutes, the weight the forecast gives it. */
export function middleOf(size: string): number | undefined {
  const b = SIZE_BANDS.find((x) => x.size === size);
  return b ? (b.from + b.to) / 2 : undefined;
}

/** Where measured agent minutes fall against a size's band. */
export function against(size: Size, minutes: number): 'below' | 'in' | 'above' {
  const b = SIZE_BANDS.find((x) => x.size === size)!;
  return minutes < b.from ? 'below' : minutes >= b.to ? 'above' : 'in';
}

const BAND_WORDS: Readonly<Record<Size, string>> = { XS: 'under 5 minutes', S: '5 to 15 minutes', M: '15 to 45 minutes', L: '45 minutes to 2 hours', XL: '2 to 6 hours' };

/** A size's band in words: "S, 5 to 15 minutes". */
export const bandText = (size: Size): string => `${size}, ${BAND_WORDS[size]}`;

/**
 * A size label value on a kind on the scale: a size of the scale as it
 * is, an old word as its size, and a number of minutes (or its digits) as
 * the band that holds it. Anything else is refused with the bands.
 */
export function sizeValue(value: unknown): Size {
  if (typeof value === 'string' && isSize(value.trim().toUpperCase())) return value.trim().toUpperCase() as Size;
  if (typeof value === 'string' && OLD_SIZES[value.trim().toLowerCase()]) return OLD_SIZES[value.trim().toLowerCase()]!;
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\s*\d+(\.\d+)?\s*(m|min|minutes)?\s*$/i.test(value) ? Number.parseFloat(value) : Number.NaN;
  if (Number.isFinite(n)) return bandOf(n);
  throw badRequest(`label size is a band of agent time: ${SIZES.map((s) => bandText(s)).join('; ')}. Give the size, or the estimate in agent minutes and the hub sets its band (VAN-3174)`);
}

/** The values a query for size `value` matches: the size as typed, and its old word or its band, so a query saved before the scale still finds its work. */
export function sizeWords(value: string): string[] {
  const v = value.trim();
  const band = isSize(v.toUpperCase()) ? (v.toUpperCase() as Size) : OLD_SIZES[v.toLowerCase()];
  const old = band ? Object.keys(OLD_SIZES).find((w) => OLD_SIZES[w] === band) : undefined;
  return [...new Set([value, ...(band ? [band] : []), ...(old ? [old] : [])])];
}

/** How far back finished work counts toward what a size means now. */
export const SIZE_DAYS = 90;
/** How many finished items of a size it takes before what they took says anything. */
export const SIZE_SAMPLE = 5;
/** How many times its real time a kind's estimates may run, at the median, before an insight says they run high. */
export const ESTIMATE_HIGH = 2;

/** Whether a kind's estimates run high: a median past ESTIMATE_HIGH, on enough items to say so. */
export const estimatesHigh = (scored: number, ratio: number): boolean => scored >= SIZE_SAMPLE && ratio > ESTIMATE_HIGH;

/** Whether most of a size's finished items took more than one run, on enough of them to say so. */
export const overruns = (finished: number, over: number): boolean => finished >= SIZE_SAMPLE && over * 2 > finished;

/** An estimate over its real time, in words: "2.1 times". */
export const timesText = (ratio: number): string => `${(Math.round(ratio * 10) / 10).toFixed(1)} times`;
