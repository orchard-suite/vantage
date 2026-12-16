/** Delivery that failed on a stage's evidence (VAN-3064), as an item keeps it until newer evidence for that stage succeeds. */
export interface Failed {
  /** The stage whose evidence failed. */
  readonly stage: string;
  /** What failed, in words: "the deployment to test failed", "check signoff failed: the service answered 503". */
  readonly what: string;
  /** Where to see it: the deployment's run, when the catalog gave one. */
  readonly link?: string;
  /** The named check that failed, when a check did. */
  readonly check?: string;
  readonly at: string;
}
