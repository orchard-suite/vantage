/**
 * An item's place in a plan (VAN-3211). A plan is a set of work a person
 * filled by hand, in the order they gave. A piece of work is in one plan
 * at a time, or in none, which is the backlog. Joining a plan, moving in
 * it, and leaving it are each one `planned` event on the item, so a
 * plan's burndown and what it carried over are read from history.
 */
export interface InPlan {
  /** The plan, by its item's id. */
  readonly id: string;
  /** Its place among the plan's items: a fractional rank, compared byte by byte. */
  readonly rank: string;
}
