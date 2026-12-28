/**
 * Open work played forward (VAN-3211): each item starts once what it
 * waits on is done and a builder is free, in the order given, and takes as
 * long as finished work of its kind and size took. One engine answers when
 * a running plan is likely done and when each piece of started work is
 * likely to start, so the two never disagree. It never guesses: work whose
 * end nobody can say keeps its builder, and what waits on it has no time.
 * Pure.
 */
export interface AheadWork {
  readonly key: string;
  /** Minutes finished work like it took; none when it was never measured. */
  readonly minutes?: number;
  /** A builder is at it: the minutes it still takes, or null when nobody can say. */
  readonly left?: number | null;
  /** What of the work given it waits on, by key. */
  readonly waits: readonly string[];
  /** What it waits on that none of the work given ends. */
  readonly outside?: readonly string[];
  /** The builder limits it takes a place under. */
  readonly seats: readonly string[];
}

/** When one item starts and ends, in minutes from now; none of a time nobody can say. */
export interface AheadTime {
  readonly start?: number;
  readonly end?: number;
  /** What it starts right after, or waits on with no end in sight; none when it waits for a free builder. */
  readonly after?: string;
}

/** Plays the work forward: when each item starts and ends, with `limits` builders at once under each seat. */
export function playForward(work: readonly AheadWork[], limits: ReadonlyMap<string, number>): Map<string, AheadTime> {
  const inside = new Set(work.map((w) => w.key));
  const times = new Map<string, AheadTime>();
  const at: { readonly end: number; readonly seats: readonly string[] }[] = [];
  const take = (w: AheadWork, start: number, minutes: number | null | undefined, after?: string): void => {
    const end = minutes === undefined || minutes === null ? Infinity : start + minutes;
    times.set(w.key, { start, ...(end < Infinity ? { end } : {}), ...(after ? { after } : {}) });
    at.push({ end, seats: w.seats });
  };
  for (const w of work) if (w.left !== undefined) take(w, 0, w.left);
  let left = work.filter((w) => w.left === undefined);
  const endOf = (key: string): number => (inside.has(key) ? (times.get(key)?.end ?? Infinity) : 0);
  for (let now = 0; left.length; ) {
    for (const w of left) {
      if (w.outside?.length || w.waits.some((k) => endOf(k) > now)) continue;
      if (w.seats.some((s) => at.filter((a) => a.end > now && a.seats.includes(s)).length >= (limits.get(s) ?? Infinity))) continue;
      take(w, now, w.minutes, now > 0 ? w.waits.find((k) => endOf(k) === now) : undefined);
    }
    left = left.filter((w) => !times.has(w.key));
    now = Math.min(...at.map((a) => a.end).filter((e) => e > now));
    if (now === Infinity) break;
  }
  for (const w of left) {
    const after = w.outside?.[0] ?? w.waits.find((k) => endOf(k) === Infinity);
    times.set(w.key, after ? { after } : {});
  }
  return times;
}

/** One open item of a plan, as its likely end reads it. */
export interface LikelyWork extends Pick<AheadWork, 'key' | 'minutes' | 'waits' | 'outside'> {
  /** Minutes a builder has been at it. */
  readonly spent?: number;
}

/** An item someone is on past its usual time still takes a little longer. */
const TAIL = 5;
const SEAT = 'plan';

/** Minutes until the last of the work is done with `builders` at once; none while a part of it has no end anyone can say. */
export function minutesLeft(work: readonly LikelyWork[], builders: number): number | undefined {
  if (!work.length) return undefined;
  const times = playForward(
    work.map(({ spent, ...w }) => ({ ...w, seats: [SEAT], ...(spent === undefined ? {} : { left: w.minutes === undefined ? null : Math.max(TAIL, w.minutes - spent) }) })),
    new Map([[SEAT, builders]]),
  );
  const ends = [...times.values()].map((t) => t.end);
  return ends.some((e) => e === undefined) ? undefined : Math.max(...ends.map((e) => e!));
}
