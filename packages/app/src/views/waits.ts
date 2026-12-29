/** What waits on what, as pairs, and the line of work through some of it: every picture that draws waits walks them here. */

/** One wait: the work in front, and the work that starts after it. */
export type Wait = readonly [front: string, after: string];

/** All that some work waits on, back to the first of it, and all it frees, down to the last: never what else those wait on or free. */
export function waitsThrough(waits: readonly Wait[], keys: readonly string[]): { readonly on: readonly Wait[]; readonly by: readonly Wait[] } {
  const walk = (from: 0 | 1): readonly Wait[] => {
    const at = new Map<string, Wait[]>();
    for (const w of waits) (at.get(w[from]) ?? at.set(w[from], []).get(w[from])!).push(w);
    const out: Wait[] = [];
    // Each key is walked once, so a loop ends.
    const seen = new Set(keys);
    for (const k of seen) {
      for (const w of at.get(k) ?? []) {
        out.push(w);
        seen.add(w[from === 0 ? 1 : 0]);
      }
    }
    return out;
  };
  return { on: walk(1), by: walk(0) };
}
