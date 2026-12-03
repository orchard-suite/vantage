/**
 * What a discarded item says of itself (VAN-3109): a read of its key
 * answers one line, and a live item's link to it reads as discarded,
 * naming the item that replaced it.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import type { Discarded } from './state.ts';

/** The key of the item that replaced it, when one was named and still stands. */
async function replacedBy(db: Db, d: Discarded): Promise<string | undefined> {
  return d.to ? (await maybe<{ key: string }>(db, 'select key from item_rows where id = $1', [d.to]))?.key : undefined;
}

/** The one line a read of a discarded item's key answers: when, by whom, why, and what replaced it. */
export async function discardedLine(db: Db, key: string, d: Discarded): Promise<string> {
  const who = (await maybe<{ name: string }>(db, 'select coalesce(display_name, email, subject) as name from users where id = $1', [d.by]))?.name ?? 'a person';
  const to = await replacedBy(db, d);
  return `${key} is discarded: ${who} discarded it on ${dayOf(d.at)}, saying "${d.note}"${to ? `; see ${to}` : ''}. Its history is kept; its owner, its workspace's owner, or an admin restores it: vantage_item {"item":"${key}","restore":{"note":"why"}}`;
}

/** How a link names a discarded item: its key, marked, with the item that replaced it. */
export async function discardedMark(db: Db, key: string, d: Discarded): Promise<string> {
  const to = await replacedBy(db, d);
  return `${key} (discarded${to ? `, see ${to}` : ''})`;
}
