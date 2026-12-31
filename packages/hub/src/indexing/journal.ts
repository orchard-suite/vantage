/**
 * Journal days as the index reads them (VAN-3084): one indexed item per
 * day of a workspace's journal, read from the journal store (VAN-3083).
 * A day's write reaches the index feed by the trigger on `journal_days`.
 */
import { mayLeaveSql } from '../areas/area.ts';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { dayText, journalDays } from '../journal/store.ts';
import { dayLink } from '../journal/text.ts';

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

/** The most days of one workspace the index reads at once. */
const DAYS_MAX = 100_000;

/** The feed's id for a journal day: the workspace and the day. */
export const journalThing = (workspaceId: string, day: string): string => `${workspaceId}/${day}`;

/** The days a workspace's journal has a page for. */
export async function journalDaysIn(ctx: AppContext, workspaceId: string): Promise<readonly string[]> {
  return (await journalDays(ctx, workspaceId, {}, DAYS_MAX)).map((d) => d.day);
}

/** One day of a workspace's journal, or none when the day has no page. */
export async function journalDayOf(ctx: AppContext, workspaceId: string, day: string): Promise<JournalDay | undefined> {
  const ws = await maybe<{ id: string; org_id: string; slug: string; name: string; kind: string; owner_email: string | null }>(ctx.db, 'select w.id, w.org_id, w.slug, w.name, w.kind, u.email as owner_email from workspaces w left join users u on u.id = w.owner_user_id where w.id = $1 and ' + mayLeaveSql('w'), [workspaceId]);
  if (!ws) return undefined;
  const state = await dayText(ctx, ws, day);
  if (!state.head || !state.text.trim()) return undefined;
  return { workspaceId, day, title: `${ws.name} journal, ${day}`, text: state.text, url: dayLink(ctx, ws.slug, day), owner: ws.kind === 'personal' ? (ws.owner_email ?? '') : '', updatedAt: state.head.createdAt };
}
