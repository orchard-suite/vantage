/** What a move sends: the state to move to, and what the move carries. */
export interface MoveInput {
  readonly to: string;
  readonly note?: string | undefined;
  readonly revision?: string | undefined;
  /** The day the work was done, YYYY-MM-DD, on a report-done move only: an attestation, never proof (VAN-3038). */
  readonly on?: string | undefined;
  /** For a proposal: accept every change (true) or the ones named by id; the move to its accepted state carries it (VAN-3028). */
  readonly accept?: true | readonly string[] | undefined;
}
