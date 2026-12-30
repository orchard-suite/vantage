/**
 * Times kept as counts by bucket, so a day's typical wait is read from the
 * day's counts and never from its answers. Each bucket is a fifth wider
 * than the one before, so what is read back is within a tenth of the truth.
 */
const STEP = Math.log(1.2);
export const bucketOf = (ms: number): number => Math.max(0, Math.round(Math.log(Math.max(1, ms)) / STEP));
const middle = (bucket: number): number => Math.exp(bucket * STEP);

/** The time a share of the counted ones came in under: `quantile(counts, 0.5)` is the typical one. None counted, none answered. */
export function quantile(counts: ReadonlyMap<number, number>, share: number): number | undefined {
  const all = [...counts].sort(([a], [b]) => a - b);
  const total = all.reduce((n, [, c]) => n + c, 0);
  if (!total) return undefined;
  let seen = 0;
  for (const [bucket, n] of all) {
    seen += n;
    if (seen >= total * share) return middle(bucket);
  }
  return middle(all.at(-1)![0]);
}
