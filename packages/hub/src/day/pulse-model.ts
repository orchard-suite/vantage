/**
 * The Agents lane's pulse as the page holds it (VANW-1378): how many
 * events the person's agents made in each minute, and which runs and
 * conversations made them. The day's read carries the whole day; each
 * `pulse` on the person's stream carries the minutes that just changed, in
 * the same shape, and the page folds it in.
 */

/** A minute (since the epoch), its events, the places in `sources` of what made them, and how many each made, in the same order. */
export type PulseBin = readonly [minute: number, events: number, sources: readonly number[], counts: readonly number[]];

/** A run or a conversation that made events: `run:<id>` or `conversation:<id>`, what it is called, and where it opens. */
export interface PulseSource {
  readonly id: string;
  readonly title: string;
  readonly href: string;
}

export interface DayPulse {
  readonly bins: readonly PulseBin[];
  readonly sources: readonly PulseSource[];
}

/** An instant's minute since the epoch. */
export const minuteOf = (at: number): number => Math.floor(at / 60_000);

/**
 * Folds newer minutes into a pulse. A minute's count only grows, so the
 * larger of the two holds, for the minute and for each of its sources, and
 * its sources are both sides' together: a pulse that crossed a newer read
 * of the day never takes anything back.
 */
export function foldPulse(was: DayPulse | undefined, news: DayPulse): DayPulse {
  const sources = [...(was?.sources ?? [])];
  const at = new Map(sources.map((s, i) => [s.id, i]));
  const place = (s: PulseSource): number => {
    const i = at.get(s.id);
    if (i !== undefined) return i;
    sources.push(s);
    at.set(s.id, sources.length - 1);
    return sources.length - 1;
  };
  const bins = new Map((was?.bins ?? []).map((b) => [b[0], b]));
  for (const [minute, events, from, counts] of news.bins) {
    const old = bins.get(minute);
    const made = new Map((old?.[2] ?? []).map((i, k) => [i, old?.[3][k] ?? 0]));
    from.forEach((i, k) => {
      const s = news.sources[i];
      if (!s) return;
      const own = place(s);
      made.set(own, Math.max(made.get(own) ?? 0, counts[k] ?? 0));
    });
    bins.set(minute, [minute, Math.max(events, old?.[1] ?? 0), [...made.keys()], [...made.values()]]);
  }
  return { bins: [...bins.values()].sort((a, b) => a[0] - b[0]), sources };
}

/** Each source's busy minutes, in order: a minute and the events it made in it. */
export function busyBySource(pulse: DayPulse | undefined): Map<string, (readonly [minute: number, events: number])[]> {
  const out = new Map<string, (readonly [minute: number, events: number])[]>();
  for (const [minute, , from, counts] of pulse?.bins ?? [])
    from.forEach((i, k) => {
      const s = pulse!.sources[i];
      if (!s) return;
      const own = out.get(s.id);
      if (own) own.push([minute, counts[k] ?? 0]);
      else out.set(s.id, [[minute, counts[k] ?? 0]]);
    });
  return out;
}
