/**
 * Where a plan's time went (VAN-3211): one clock from its start to its
 * close, on which every moment is one thing. While anybody builds any of its
 * work it was being built; else, while a question waits, it waited on a
 * person; else, while work waits on other work, it waited on that; else
 * nobody was on it. So the parts add up to the time that passed, however
 * many of its items ran at once. Nothing here reads the database.
 */
import type { Ev } from './plan-review.ts';

export type Phase = 'built' | 'you' | 'other' | 'idle';
export const PHASES: readonly Phase[] = ['built', 'you', 'other', 'idle'];

export interface Span {
  readonly from: number;
  readonly to: number;
}
export interface Stretch extends Span {
  readonly phase: Phase;
}

/** One item's own time: when it was built, when its questions waited, and when it waited on other work. The three may overlap. */
export type Lane = Readonly<Record<Exclude<Phase, 'idle'>, readonly Span[]>>;

const at = (e: Pick<Ev, 'at'>): number => Date.parse(e.at);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** The parts of some spans that lie inside others. */
export const within = (spans: readonly Span[], inside: readonly Span[]): Span[] =>
  spans.flatMap((s) => inside.flatMap((w) => (Math.min(s.to, w.to) > Math.max(s.from, w.from) ? [{ from: Math.max(s.from, w.from), to: Math.min(s.to, w.to) }] : [])));

/** The time some spans cover, each moment once. */
export function covered(spans: readonly Span[]): number {
  let sum = 0;
  let end = -Infinity;
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    sum += Math.max(0, s.to - Math.max(s.from, end));
    end = Math.max(end, s.to);
  }
  return sum;
}

/** An item of this hub, which a wait can be on; a release, a pipeline, and a run are part of finishing its own work. */
export const isItemId = (target: unknown): target is string => typeof target === 'string' && !target.includes(':') && !target.includes('/');

const settled = (e: Ev): boolean => e.type === 'moved' && (e.data['class'] === 'done' || e.data['class'] === 'parked');

/** The time from each event that opens a span to the first after it that closes one. */
function spans(list: readonly Ev[], opens: (e: Ev) => number | undefined, closes: (e: Ev) => boolean, end: number): Span[] {
  const out: Span[] = [];
  let from: number | undefined;
  for (const e of list) {
    if (from === undefined) from = opens(e);
    else if (closes(e)) {
      out.push({ from, to: at(e) });
      from = undefined;
    }
  }
  return from === undefined ? out : [...out, { from, to: end }];
}

/**
 * An item's time from its own events, in order, inside the time the plan held
 * it. A builder holds it from its claim until it lets go, reports its run, or
 * the item is done. Work nobody claimed is a person's own: it is built while
 * it is in progress. `doneAt` says when another item was done.
 */
export function laneOf(list: readonly Ev[], held: readonly Span[], end: number, doneAt: (item: string, from: number) => number | undefined): Lane {
  const claims = spans(list, (e) => (e.type === 'claimed' ? Date.parse(str(e.data['began']) ?? e.at) : undefined), (e) => e.type === 'released' || e.type === 'ran' || settled(e), end);
  const own = claims.length ? claims : spans(list, (e) => (e.type === 'moved' && e.data['class'] === 'in-progress' ? at(e) : undefined), (e) => e.type === 'moved' && e.data['class'] !== 'in-progress', end);
  const last = list.filter((e) => e.type === 'moved').at(-1);
  // Once it is done, nothing of it waits any more.
  const over = last && settled(last) ? at(last) : end;
  const wait = (e: Ev, to: number | undefined): Span => ({ from: at(e), to: Math.min(to ?? over, over) });
  const after = (e: Ev, ends: (x: Ev) => boolean): number | undefined => {
    const x = list.slice(list.indexOf(e) + 1).find(ends);
    return x && at(x);
  };
  const you = list.filter((e) => e.type === 'asked').map((a) => wait(a, after(a, (e) => (e.type === 'answered' || e.type === 'withdrawn') && e.data['asked'] === a.data['id'])));
  const other = list.flatMap((l) => {
    const target = l.data['target'];
    if (l.type !== 'linked' || l.data['rel'] !== 'waits-on' || !isItemId(target)) return [];
    const ends = [after(l, (e) => e.type === 'unlinked' && e.data['rel'] === 'waits-on' && e.data['target'] === target), doneAt(target, at(l))].filter((x) => x !== undefined);
    return [wait(l, ends.length ? Math.min(...ends) : undefined)];
  });
  return { built: within(own, held), you: within(you, held), other: within(other, held) };
}

/** The whole time as one run of stretches, each moment the first of these that any lane says: built, waiting on a person, waiting on other work, else nobody on it. */
export function clockOf(lanes: readonly Lane[], whole: Span): Stretch[] {
  const steps: { readonly t: number; readonly phase: Exclude<Phase, 'idle'>; readonly by: 1 | -1 }[] = [];
  for (const lane of lanes)
    for (const phase of ['built', 'you', 'other'] as const)
      for (const s of within(lane[phase], [whole])) steps.push({ t: s.from, phase, by: 1 }, { t: s.to, phase, by: -1 });
  steps.sort((a, b) => a.t - b.t);
  const open = { built: 0, you: 0, other: 0 };
  const out: Stretch[] = [];
  let from = whole.from;
  const upTo = (to: number): void => {
    if (to <= from) return;
    const phase: Phase = open.built ? 'built' : open.you ? 'you' : open.other ? 'other' : 'idle';
    const before = out.at(-1);
    if (before?.phase === phase) out[out.length - 1] = { ...before, to };
    else out.push({ phase, from, to });
    from = to;
  };
  for (const s of steps) {
    upTo(s.t);
    open[s.phase] += s.by;
  }
  upTo(whole.to);
  return out;
}

/** Whole minutes, and never none for time that passed. */
export const minutesOf = (ms: number): number => (ms > 0 ? Math.max(1, Math.round(ms / 60_000)) : 0);

/**
 * The minutes of each part, whole, which add up to the minutes of them all.
 * Each part is rounded as an item's own time is, so the two never differ on
 * one page, and the time nobody was on it takes what rounding leaves. With
 * none of that, the last part that has minutes to give does.
 */
export function partsOf(clock: readonly Stretch[]): Readonly<Record<Phase, number>> & { readonly total: number } {
  const ms = (p: Phase): number => clock.filter((s) => s.phase === p).reduce((n, s) => n + s.to - s.from, 0);
  const total = minutesOf(PHASES.reduce((n, p) => n + ms(p), 0));
  const out = { built: minutesOf(ms('built')), you: minutesOf(ms('you')), other: minutesOf(ms('other')), idle: 0 };
  let left = total - out.built - out.you - out.other;
  if (left > 0 && ms('idle')) return { ...out, idle: left, total };
  // A part keeps its last minute while another has one to give.
  for (const least of [1, 0])
    for (const p of ['other', 'you', 'built'] as const) {
      if (!left || !out[p]) continue;
      const to = Math.max(least, out[p] + left);
      left -= to - out[p];
      out[p] = to;
    }
  return { ...out, total };
}
