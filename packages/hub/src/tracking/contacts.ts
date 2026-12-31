/**
 * A customer's contact details on a request a tracker brought (VAN-3155
 * point 18). They are personal data, which only a restricted space holds
 * (VAN-2015), so they are kept in such a space alone, in a table of their
 * own: never a label, never in the search index, and never in an event,
 * which says only which of them changed. A space that stops being
 * restricted drops them, and an item's erasing does too.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { holds, levelOf } from '../scopes/level.ts';

/** Each detail by the name its tracker gives the field: Contact email, Contact phone. */
export type Contacts = Readonly<Record<string, string>>;

/** Whether a space at this level may hold a customer's contact details. */
export const holdsContacts = (level: string | null | undefined): boolean => holds(levelOf(level), 'restricted');

/** An item's contact details, for its own space's people; none once its space is not restricted. */
export async function contactsOf(db: Db, itemId: string): Promise<Contacts | undefined> {
  const row = await maybe<{ details: Contacts; level: string | null }>(db, 'select c.details, w.level from item_contacts c join item_rows i on i.id = c.item_id join workspaces w on w.id = i.workspace_id where c.item_id = $1', [itemId]);
  return row && holdsContacts(row.level) && Object.keys(row.details).length ? row.details : undefined;
}

/** Keeps an item's contact details as its tracker has them now; answers the names of the ones that changed. */
export async function keepContacts(tx: Db, itemId: string, now: Contacts): Promise<string[]> {
  const was = (await maybe<{ details: Contacts }>(tx, 'select details from item_contacts where item_id = $1', [itemId]))?.details ?? {};
  const changed = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((k) => was[k] !== now[k]).sort();
  if (!changed.length) return [];
  if (Object.keys(now).length) await tx.query('insert into item_contacts (item_id, details) values ($1, $2) on conflict (item_id) do update set details = excluded.details, updated_at = now()', [itemId, JSON.stringify(now)]);
  else await tx.query('delete from item_contacts where item_id = $1', [itemId]);
  return changed;
}

/** Drops every contact detail a space's items hold. */
export const dropContacts = async (db: Db, workspaceId: string): Promise<void> => void (await db.query('delete from item_contacts where item_id in (select id from item_rows where workspace_id = $1)', [workspaceId]));
