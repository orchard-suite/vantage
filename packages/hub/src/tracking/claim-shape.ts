/** A claim on an item and how it ends (VAN-2009, VAN-3080). */
/**
 * A claim belongs to one run (VAN-2009): the person it is for, the agent
 * that made it when an agent did, and the run, which only a call from the
 * same run renews.
 */
export interface Claim {
  readonly userId: string;
  readonly agentId: string | null;
  readonly run: string;
  readonly until: string;
}

/**
 * How a claim ended (VAN-3080): the run finished or let go; its session
 * exited; its beats stopped; it ran past its end with no bridge to beat; a
 * person stopped it; the turn of the builder a Start opened ended with
 * nothing of its own still running (rest.ts), so its conversation rests; or
 * the machine that ran that builder started again while it worked
 * (`restarted`), the machine's doing, never the item's.
 */
export const RELEASE_HOWS = ['finished', 'released', 'exited', 'lost', 'lapsed', 'stopped', 'rested', 'restarted'] as const;
export type ReleaseHow = (typeof RELEASE_HOWS)[number];

/** The ends that leave work unfinished, after which the same agent may resume first. */
export const UNFINISHED: readonly ReleaseHow[] = ['exited', 'lost', 'lapsed'];

/** How long, after a run ends unfinished, its item is held for the same agent to resume. */
export const RESUME_MINUTES = 2;

/** The agent an item is held for after a run ended unfinished, the run that ended, and until when. */
export interface Resume {
  readonly agentId: string;
  readonly run: string;
  readonly until: string;
  /** A wake made the hold (ORC-1021): only the session that waited may claim it, not any run of its agent. */
  readonly woke?: true;
}
