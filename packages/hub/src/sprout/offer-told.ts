/** What Sprout reads, with the person's next message, of each card of work they answered since it last heard: told once. It reaches nothing past the database, so the turn's code reads it without the code that starts work. */
import type { Db } from '../db/db.ts';

export async function untoldOffers(db: Db, conversationId: string): Promise<string | undefined> {
  const rows = await db.query<{ title: string; state: 'started' | 'dropped'; result: string | null; key: string | null; created_at: Date }>(
    `update sprout_offers o set told = true where o.conversation_id = $1 and not o.told and o.state in ('started', 'dropped')
      returning o.work->>'title' as title, o.state, o.result, (select i.key from item_rows i where i.id = o.item_id) as key, o.created_at`,
    [conversationId],
  );
  if (!rows.length) return undefined;
  const lines = rows
    .sort((a, b) => a.created_at.getTime() - b.created_at.getTime())
    .map((r) => (r.state === 'dropped' ? `- "${r.title}": the person put the card away. Nothing was started. Do not show it again unless they ask.` : `- "${r.title}": the person pressed Start${r.key ? `, and it is ${r.key}` : ''}. ${r.result ?? ''}`.trim()));
  return `[Since your last turn, of the cards for work:\n${lines.join('\n')}]`;
}
