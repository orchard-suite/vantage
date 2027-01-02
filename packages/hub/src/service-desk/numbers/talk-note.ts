/** What someone writes down for a talk with a person of the desk about how they work the queue. Each keeps their own. */
import type { AppContext } from '../../context.ts';
import type { Db } from '../../db/db.ts';
import type { Principal } from '../../auth/principal.ts';
import { maybe } from '../../db/db.ts';
import { HttpError } from '../../http.ts';
import { handsOf, type DeskHand } from '../hand.ts';
import { numbersDesks, type NumbersDesk } from './look.ts';

export const NOTE_MAX = 4_000;

/** A person of a desk whose own numbers the reader may read: theirs, or anyone's for whoever runs the desk. */
export async function personOn(ctx: AppContext, p: Principal, slug: string, person: string): Promise<{ readonly desk: NumbersDesk; readonly who: DeskHand }> {
  const { desk } = await numbersDesks(ctx, p, slug);
  const who = desk.names || person === p.userId ? (await handsOf(ctx.dbRead, desk.id)).find((h) => h.id === person) : undefined;
  if (!who) throw new HttpError(404, 'There is no such page on this service desk.');
  return { desk, who };
}

export const noteOf = async (db: Db, desk: string, person: string, by: string): Promise<string> => (await maybe<{ text: string }>(db, 'select text from desk_talk_notes where workspace_id = $1 and user_id = $2 and by = $3', [desk, person, by]))?.text ?? '';

/** Keeps a note, or with no words takes it away. */
export async function keepNote(ctx: AppContext, p: Principal, input: { readonly desk: string; readonly who: string; readonly text: string }): Promise<void> {
  const { desk, who } = await personOn(ctx, p, input.desk, input.who);
  const text = input.text.trim();
  if (!text) await ctx.db.query('delete from desk_talk_notes where workspace_id = $1 and user_id = $2 and by = $3', [desk.id, who.id, p.userId]);
  else await ctx.db.query('insert into desk_talk_notes (workspace_id, user_id, by, org_id, text) values ($1, $2, $3, $4, $5) on conflict (workspace_id, user_id, by) do update set text = excluded.text, at = now()', [desk.id, who.id, p.userId, p.orgId, text]);
}
