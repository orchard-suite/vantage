/**
 * What Sprout wrote in a conversation, noted by the hub at the write
 * (VAN-5042 point 11). Every store that saves a thing for a person (a
 * document, a record, a file) notes it here when the caller is Sprout in a
 * conversation, so a card never rests on what a tool's answer says: an
 * answer cut short, or a write through the hub's API that answers in its
 * own shape, still leaves its note. The step that ends next takes the
 * notes into its end, and the chat draws a card for each.
 */
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import type { MadeThing } from './turn-things-shape.ts';

/** Notes one thing Sprout made or saved; a caller that is not Sprout in a conversation notes nothing. */
export async function noteMade(db: Db, p: Principal, thing: MadeThing): Promise<void> {
  if (!p.conversation) return;
  await db.query('insert into sprout_made (conversation_id, thing) values ($1, $2)', [p.conversation, JSON.stringify(thing)]);
}

/**
 * Takes every thing noted for a conversation and not yet taken, in the
 * order it was written, so each lands in one step's end alone. A write
 * finishes before its step ends, so a step's end finds its own; one that
 * runs beside it may take a note of the other's, which shows its card in
 * the same run of steps. A turn starts by taking what no step took.
 */
export async function takeMade(db: Db, conversationId: string): Promise<MadeThing[]> {
  const rows = await db.query<{ id: string; thing: MadeThing }>('delete from sprout_made where conversation_id = $1 returning id, thing', [conversationId]);
  return rows.sort((a, b) => Number(a.id) - Number(b.id)).map((r) => r.thing);
}
