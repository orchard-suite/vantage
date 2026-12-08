/**
 * Finding a person's conversations by what was said in them: their own
 * messages and Sprout's answers. The list finds titles itself; this answers
 * the conversations whose words match, each with the line that matched, so
 * the list can show why a row is there.
 */
import type { Db } from '../db/db.ts';
import type { ConversationMatch } from './contract.ts';
import type { Owner } from './store.ts';

/** The most conversations one search answers. */
export const SEARCH_LIMIT = 20;
/** How much of a message the line around a match shows, before and after it. */
const BEFORE = 40;
const AFTER = 120;

/** The words of a query, each matched anywhere, in any order. */
export function searchWords(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0)
    .slice(0, 8);
}

const likeOf = (word: string): string => `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** The part of `text` around its first match, on one line, with an ellipsis where it was cut. */
export function snippetOf(text: string, words: readonly string[]): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const lower = flat.toLowerCase();
  const at = Math.min(...words.map((w) => lower.indexOf(w)).filter((i) => i >= 0), flat.length);
  const start = Math.max(0, at - BEFORE);
  const end = Math.min(flat.length, at + AFTER);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`;
}

/** The owner's conversations whose messages hold every word, the most recent first, each with its latest matching message. */
export async function searchConversations(db: Db, owner: Owner, query: string): Promise<ConversationMatch[]> {
  const words = searchWords(query);
  if (words.length === 0) return [];
  const rows = await db.query<{ id: string; source: 'user' | 'assistant'; text: string }>(
    `with mine as (select id from sprout_conversations where org_id = $1 and user_id = $2 and not side),
       said as (
         select e.conversation_id as id, 'user' as source, e.body->>'text' as text, e.seq
           from sprout_events e join mine m on m.id = e.conversation_id
          where e.body->>'kind' = 'sent' and e.body->>'text' ilike all($3::text[])
         union all
         select e.conversation_id, 'assistant', string_agg(e.body->>'delta', '' order by e.seq), max(e.seq)
           from sprout_events e join mine m on m.id = e.conversation_id
          where e.body->>'kind' = 'text'
          group by e.conversation_id, e.body->>'turn', e.body->>'block'
         having string_agg(e.body->>'delta', '' order by e.seq) ilike all($3::text[])
       ),
       latest as (select distinct on (id) id, source, text, seq from said order by id, seq desc)
     select l.id, l.source, l.text from latest l join sprout_conversations c on c.id = l.id order by c.updated_at desc limit $4`,
    [owner.orgId, owner.userId, words.map(likeOf), SEARCH_LIMIT],
  );
  return rows.map((r) => ({ id: r.id, source: r.source, snippet: snippetOf(r.text, words) }));
}
