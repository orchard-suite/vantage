/**
 * When a running plan is likely done (VAN-3211): its open work played
 * forward, each item for as long as finished work of its kind and size
 * took, started once what it waits on is done and a builder is free. It
 * answers minutes from now, and nothing at all while a part of the work
 * is not measured or waits on something outside the plan. Pure.
 */
export interface LikelyWork {
  readonly key: string;
  /** Minutes finished work like it took; none when it was never measured. */
  readonly minutes?: number;
  /** Minutes a builder has been at it. */
  readonly spent?: number;
  /** What in the plan it waits on, by key. */
  readonly waits: readonly string[];
  /** It waits on something no item of the plan starts. */
  readonly outside?: true;
}

/** An item someone is on past its usual time still takes a little longer. */
const TAIL = 5;

/** Minutes until the last of the work is done with `builders` at once. */
export function minutesLeft(work: readonly LikelyWork[], builders: number): number | undefined {
  if (!work.length || builders < 1 || work.some((w) => w.minutes === undefined || w.outside)) return undefined;
  const open = new Set(work.map((w) => w.key));
  const ends = new Map<string, number>();
  const running: number[] = [];
  for (const w of work) {
    if (w.spent === undefined) continue;
    const at = Math.max(TAIL, w.minutes! - w.spent);
    ends.set(w.key, at);
    running.push(at);
  }
  let left = work.filter((w) => w.spent === undefined);
  while (left.length) {
    const ready = left.filter((w) => w.waits.every((k) => !open.has(k) || ends.has(k)));
    // Two items that wait on each other never end.
    if (!ready.length) return undefined;
    const from = (w: LikelyWork): number => Math.max(0, ...w.waits.map((k) => ends.get(k) ?? 0));
    const next = ready.reduce((a, b) => (from(b) < from(a) ? b : a));
    running.sort((a, b) => a - b);
    // A builder is free once fewer than all of them are at work: the one that ends soonest gives its place.
    const seat = running.length >= builders ? running[running.length - builders]! : 0;
    const end = Math.max(from(next), seat) + next.minutes!;
    ends.set(next.key, end);
    running.push(end);
    left = left.filter((w) => w !== next);
  }
  return Math.max(...ends.values());
}
