/**
 * An alignment as its event keeps it (VAN-3151): an item weighed against
 * what its program wrote down. It fits, or it goes against a line; the
 * brief says what the weighing found, and a verdict against may quote the
 * line and name the record that decided it.
 */

export const VERDICTS = ['fits', 'against'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** The written line a verdict goes against. */
export interface CitedLine {
  /** The record that decided the line, by id. */
  readonly record: string;
  /** How the record was named when the line was quoted (SHOP-2001). */
  readonly ref: string;
  /** The line's own words. */
  readonly quote: string;
}

export interface Aligned {
  readonly verdict: Verdict;
  readonly brief: string;
  readonly line?: CitedLine;
}
