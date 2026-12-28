/**
 * A person's conversation for the day (VAN-5042 point 5): one a day, made
 * at their first message of it, in their own time zone. A message sent the
 * next day makes the next one; a turn under way in yesterday's goes on
 * there, so a new day never cuts a turn in half. Once its day ends, the hub
 * settles it (tidy.ts).
 */
import type { AppContext } from '../context.ts';
import { clockIn } from '../day.ts';
import { readPrefs } from '../prefs/repo.ts';
import { knownZone } from '../prefs/model.ts';
import { zoneOf } from './instructions.ts';
import { dayConversation, type ConversationRow, type Owner } from './store.ts';

/** A day conversation's title: "Chief of staff, Wednesday, December 9". */
export function dayTitle(day: string): string {
  const at = new Date(`${day}T12:00:00Z`);
  return `Chief of staff, ${new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(at)}`;
}

/** The time zone a person's day is read in: the one their preference names, or the device's the chat sent. */
export async function zoneOfPerson(ctx: AppContext, userId: string, sent: string | undefined): Promise<string> {
  const prefs = await readPrefs(ctx.db, userId);
  return zoneOf(prefs['time.zone'], ctx.config.TIME_ZONE, sent && knownZone(sent) ? sent : undefined);
}

/** The person's day where they are. */
export async function dayOfPerson(ctx: AppContext, userId: string, sent: string | undefined, at: Date = new Date()): Promise<string> {
  return clockIn(await zoneOfPerson(ctx, userId, sent), at).day;
}

/** Today's conversation for the person, found or made now. */
export async function today(ctx: AppContext, owner: Owner, model: string, zone: string | undefined, place: { readonly host: string; readonly template?: string }): Promise<{ readonly row: ConversationRow; readonly made: boolean }> {
  const day = await dayOfPerson(ctx, owner.userId, zone);
  return dayConversation(ctx.db, owner, model, day, dayTitle(day), place);
}
