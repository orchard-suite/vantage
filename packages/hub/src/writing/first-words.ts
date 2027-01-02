/**
 * The words an agent first wrote, where the hub said them again in plainer
 * ones (writing/words-door.ts). They are kept by the key of the write that
 * carried them, so an item's event finds its own, and a page shows them one
 * press away.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { byId } from '../load/loader.ts';
import type { FirstWords } from '../tracking/questions.ts';

/** An item event's first words, in a read of rows named `e` that carry their organization and their key. */
export const FIRST_WORDS = '(select w.was from words_first w where w.org_id = e.org_id and w.key = e.idempotency_key)';

const NAMED: Readonly<Record<string, string>> = { header: 'Title', why: 'How it opened', ask: 'What it asked', stuck: 'With no answer', send: 'The button' };

/** What one piece of a write is to its reader, from its place in the act. */
function isOf(at: string): string {
  if (NAMED[at]) return NAMED[at];
  const choice = /^choices\.(\d+)\.(label|line|because)$/.exec(at);
  if (choice) return `Choice ${Number(choice[1]) + 1}${choice[2] === 'line' ? ' does' : choice[2] === 'because' ? ', why' : ''}`;
  const step = /^task\.steps\.(\d+)\.(title|body|because)$/.exec(at);
  if (step) return `Step ${Number(step[1]) + 1}${step[2] === 'body' ? ', how' : step[2] === 'because' ? ', why only you' : ''}`;
  return '';
}

/** First words as a page lists them: one piece stands alone, and several each say what they were. */
export function firstRows(was: Readonly<Record<string, string>>): FirstWords[] {
  const all = Object.entries(was);
  return all.map(([at, text]) => ({ is: all.length > 1 ? isOf(at) : '', text }));
}

/** The first words kept under each of some keys, as pages list them; only the keys that have any. */
export async function firstUnder(db: Db, orgId: string, keys: readonly string[]): Promise<ReadonlyMap<string, readonly FirstWords[]>> {
  if (!keys.length) return new Map();
  const rows = await db.query<{ key: string; was: Record<string, string> }>('select key, was from words_first where org_id = $1 and key = any($2::text[])', [orgId, keys]);
  return new Map(rows.map((r) => [r.key, firstRows(r.was)]));
}

/** First words as one text. */
export const firstText = (was: Readonly<Record<string, string>> | null | undefined): string | undefined =>
  was ? firstRows(was).map((r) => (r.is ? `${r.is}: ${r.text}` : r.text)).join('\n\n') || undefined : undefined;

/** The first words of a card on an item, as its newest wording replaced them; none when nothing was said again. */
export async function firstOnCard(ctx: AppContext, itemId: string, cardId: string): Promise<readonly FirstWords[] | undefined> {
  const read = async (pairs: readonly string[]): Promise<Map<string, readonly FirstWords[]>> => {
    const split = pairs.map((x) => x.split('\n') as [string, string]);
    const rows = await ctx.dbRead.query<{ item_id: string; card: string; was: Record<string, string> | null }>(
      `select x.item_id, x.card, (select w.was from item_events m join words_first w on w.org_id = m.org_id and w.key = m.idempotency_key where m.item_id = x.item_id and m.at = n.at limit 1) as was from unnest($1::text[], $2::text[]) as x(item_id, card)
         cross join lateral (select e.at from item_events e where e.item_id = x.item_id and ((e.type = 'asked' and e.data ->> 'id' = x.card) or (e.type = 'reworded' and e.data ->> 'asked' = x.card)) order by e.position desc limit 1) n`,
      [split.map((x) => x[0]), split.map((x) => x[1])],
    );
    return new Map(rows.flatMap((r) => (r.was ? [[`${r.item_id}\n${r.card}`, firstRows(r.was)] as const] : [])));
  };
  return byId('card-first-words', `${itemId}\n${cardId}`, ['item_events'], read);
}
