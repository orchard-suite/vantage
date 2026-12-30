/** How the Running now page says a size, a share, and a stretch of time. */
import { GB } from '../../sprout/room/keep.ts';

export const one = (x: number): string => (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, '');
/** Memory: 2.1 GB, 400 MB. */
export const gb = (bytes: number): string => (bytes < GB ? `${Math.round((bytes / GB) * 100) * 10} MB` : `${one(bytes / GB)} GB`);
/** Cores: 1.5, 0.13, so a small box never reads as none. */
export const cores = (x: number): string => (x < 1 ? String(Math.round(x * 100) / 100) : one(x));
export const pct = (part: number, whole: number): number => (whole > 0 ? Math.min(100, (part / whole) * 100) : 0);
export const share = (part: number, whole: number): string => `${Math.round(whole > 0 ? (part / whole) * 100 : 0)}%`;
export const many = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
/** Things in a sentence: a chat, a chat and a job, or a chat, a builder, and a job. */
export const listed = (all: readonly string[]): string => (all.length > 2 ? `${all.slice(0, -1).join(', ')}, and ${all.at(-1)}` : all.join(' and '));
/** How long since: 12 seconds, 6 minutes, 3 hours. */
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return many(s, 'second');
  const m = Math.round(s / 60);
  return m < 90 ? many(m, 'minute') : m < 2880 ? many(Math.round(m / 60), 'hour') : many(Math.round(m / 1440), 'day');
}
/** How long a box has run: 47 min, 1 h 12 min. */
export function ran(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
export const sum = <T>(all: readonly T[], of: (t: T) => number): number => all.reduce((s, t) => s + of(t), 0);
