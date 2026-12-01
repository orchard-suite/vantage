/**
 * Journal days as the index reads them (VAN-3084): one indexed item per
 * day of a workspace's journal. The journal store answers the two calls
 * here; until it does, a workspace has no journal days. The store queues
 * a day's change with `queueIndex` in the transaction that writes it.
 */
import type { AppContext } from '../context.ts';

export interface JournalDay {
  readonly workspaceId: string;
  /** YYYY-MM-DD. */
  readonly day: string;
  readonly title: string;
  /** The day's page, as Markdown. */
  readonly text: string;
  /** Its page on the hub. */
  readonly url: string;
  /** Whose journal it is, by email; empty for a team's. */
  readonly owner: string;
  readonly updatedAt: Date;
}

/** The feed's id for a journal day: the workspace and the day. */
export const journalThing = (workspaceId: string, day: string): string => `${workspaceId}/${day}`;

/** The days a workspace's journal holds. */
export async function journalDaysIn(_ctx: AppContext, _workspaceId: string): Promise<readonly string[]> {
  return [];
}

/** One day of a workspace's journal, or none. */
export async function journalDayOf(_ctx: AppContext, _workspaceId: string, _day: string): Promise<JournalDay | undefined> {
  return undefined;
}
