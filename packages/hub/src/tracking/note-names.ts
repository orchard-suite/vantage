/**
 * Who a note's words name, and who takes part in its thread: the people a
 * notice about it may go to, and the ones it waits on (VAN-3006).
 */
import type { Db } from '../db/db.ts';
import { normalAddress } from '../auth/address.ts';
import { peopleByAddress } from '../auth/people.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { MENTION_TOKEN } from '../comments.ts';
import { documentReaders } from '../mentions.ts';

/** A bare email after @ in a note, beside the `<@email>` a comment writes. */
const BARE = /(?:^|[\s(])@([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g;

/** The people a note names who may read the item's workspace, by id. */
export async function mentionedIn(db: Db, orgId: string, workspaceId: string, text: string): Promise<string[]> {
  const tokens = [...new Set([...[...text.matchAll(MENTION_TOKEN)].map((m) => m[1]!), ...[...text.matchAll(BARE)].map((m) => m[1]!.replace(/\.$/, ''))])];
  if (!tokens.length) return [];
  const readers = new Set((await documentReaders(db, orgId, workspaceId)).map((r) => r.id));
  const byAddress = await peopleByAddress(db, orgId, tokens);
  return [...new Set(tokens.map((t) => byAddress.get(normalAddress(t) ?? '') ?? t).filter((id) => readers.has(id)))];
}

/** The people a note's words name that it may wait on: everyone but its writer, whom their own agent may still ask. */
export async function namedOthers(db: Db, p: Principal, workspaceId: string, text: string): Promise<string[]> {
  return (await mentionedIn(db, p.orgId, workspaceId, text)).filter((id) => id !== p.userId || isAgent(p));
}

/** Who takes part in a thread, by its first event's position: whoever began it, and everyone who wrote in it. An app or the hub is nobody to tell. */
export async function inThread(db: Db, itemId: string, root: number): Promise<{ readonly by: string | null; readonly people: readonly string[] }> {
  const rows = await db.query<{ actor_id: string; root: boolean }>("select actor_id, bool_or(position = $2) as root from item_events where item_id = $1 and actor_id is not null and (position = $2 or (type = 'noted' and (data ->> 're')::bigint = $2)) group by actor_id", [itemId, root]);
  return { by: rows.find((r) => r.root)?.actor_id ?? null, people: rows.map((r) => r.actor_id) };
}
