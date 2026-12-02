/**
 * A person's hours are about them (VAN-3094, VAN-3095): an item's history,
 * the change feed, a run's events, and a program's changes show a time
 * event only to the person it is for. Their timesheet is where others with
 * the right reach read it.
 */

/** Whether event `alias` may be shown to the person bound at `$param`. */
export const TIME_SEEN = (alias: string, param: number): string => `(${alias}.type <> 'timed' or ${alias}.data ->> 'userId' = $${param})`;
