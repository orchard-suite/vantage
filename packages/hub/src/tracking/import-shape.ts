/**
 * What an item keeps of the tracker it was brought in from (VAN-3027):
 * where it came from, who wrote a note there, and what a history entry
 * there changed.
 */

/**
 * Where an item came from when an import made it (VAN-3027): the ticket,
 * where it lives, and when it was opened and closed there. The event's own
 * time is when the hub made it; the log is never backdated.
 */
export interface Imported {
  readonly ticket: string;
  readonly url: string;
  /** The tracker it came from, for the mark an item wears beside its ticket's key (VAN-3076). */
  readonly tracker?: string;
  readonly opened: string;
  readonly closed?: string;
  /** When the tracker last changed the ticket, where it says. */
  readonly updated?: string;
}

/** Who wrote a note that came from another tracker, and when: a hub person by id, or only their name there. */
/** One field a tracker's history entry changed, in the tracker's words; a value too long for a line is left out. */
export interface TrackedChange {
  readonly field: string;
  readonly from?: string;
  readonly to?: string;
}

export interface Said {
  readonly by: string | null;
  readonly name: string;
  readonly at: string;
  /** The comment's or history entry's id in the tracker, so a mirror never writes it twice. */
  readonly ref?: string;
}
