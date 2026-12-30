/** What one agent run did on an item, as the run reports it. */
export interface RunRecord {
  readonly summary: string;
  /** Where the work can be checked: a commit, a release, a link, an item. */
  readonly proof: readonly string[];
  /** What the next run must know. */
  readonly handoff?: string;
  readonly seconds?: number;
  /** When its work ended, where that was before the finish: work filed after it was done (VAN-3169). */
  readonly ended?: string;
  /** What the run cost, as its runtime reported it. */
  readonly cost?: { readonly amount: number; readonly currency: string; readonly tokens?: number };
}
