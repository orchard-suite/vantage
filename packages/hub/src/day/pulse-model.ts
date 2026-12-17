/**
 * The Agents lane's pulse as the page holds it (VANW-1378): how many
 * events the person's agents made in each minute, and which runs and
 * conversations made them. The day's read carries the whole day; each
 * `pulse` on the person's stream carries the minutes that just changed, in
 * the same shape, and the page folds it in.
 */

/** A minute (since the epoch), its events, and the places in `sources` of what made them. */
export type PulseBin = readonly [minute: number, events: number, sources: readonly number[]];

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
 * larger of the two holds, and its sources are both sides' together: a
 * pulse that crossed a newer read of the day never takes anything back.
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
  for (const [minute, events, from] of news.bins) {
    const old = bins.get(minute);
    const made = from.map((i) => news.sources[i]).filter((s): s is PulseSource => s !== undefined).map(place);
    bins.set(minute, [minute, Math.max(events, old?.[1] ?? 0), [...new Set([...(old?.[2] ?? []), ...made])]]);
  }
  return { bins: [...bins.values()].sort((a, b) => a[0] - b[0]), sources };
}
