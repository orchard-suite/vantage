/**
 * A person's own open work that their daily chief of staff brings back up
 * (VAN-5021): when a message is about the same thing as an open item of
 * theirs that has not moved in a week, the message carries it to Sprout,
 * which names it inside its answer only where it bears on it. No model
 * looks for it: the words a title shares with the message find it. At most two go with a message, each
 * at most once a day. The hub notes the ones an answer named and whether
 * the person then acted, and offers fewer when they mostly do not. Only
 * the chief's chat carries any, and only with a message its person wrote.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { personPrincipal } from '../models/desk.ts';
import { linksFor } from '../text/links.ts';
import { stateWords } from '../tracking/event-text.ts';
import { answerParts } from './journal-turn.ts';
import { quotesToPlainText } from './quotes.ts';

/** The most one message carries, and the most once a person mostly leaves them. */
const MOST = 2;
const FEWER = 1;
/** How long an item stands in one state before it is old, in days: its last write is no sign, since the hub's own upkeep writes to it too. */
const OLD_DAYS = 7;
/** How long after an answer named one that a person's move on it counts as acting on it. */
export const ACTED_DAYS = 3;
/** An item an answer named this often, that its person left each time, rests this many days. */
const LEFT_TIMES = 3;
const REST_DAYS = 30;
/** Below this share acted on, over at least this many named, a message carries fewer. */
const ACTED_SHARE = 0.2;
const JUDGED_AT = 20;
/** The newest of a person's open items a message is held against. */
const SCAN = 2000;
/** The start of a long message says what it is about; a pasted page after it does not. */
const WORDS_FROM = 1500;

interface Open {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly moved: Date;
  /** The stems of its title. */
  readonly words: readonly string[];
}

/** A stem that can say what a title is about: a word of three letters or more, never a path, a key, or a number. */
const telling = (words: readonly string[]): string[] => [...new Set(words)].filter((w) => /^[a-z]{3,}$/.test(w));

/** How alike a message and a title must be, from 0 to 1, for the title to be about the same thing: measured on a hub's own chats, where less brought up what only shared common words. */
const ALIKE = 0.28;

/**
 * The items a message is about, the closest first. A stem few of the
 * person's titles hold says more than one many do, and a long message
 * must share more: the two are held together as directions, never by how
 * many words they share.
 */
export function about<T extends Pick<Open, 'key' | 'words'>>(message: readonly string[], items: readonly T[]): T[] {
  const titles = items.map((item) => ({ item, words: telling(item.words) }));
  const held = new Map<string, number>();
  for (const t of titles) for (const w of t.words) held.set(w, (held.get(w) ?? 0) + 1);
  const weight = (w: string): number => Math.log(1 + items.length / ((held.get(w) ?? 0) + 0.5)) ** 2;
  const size = (ws: readonly string[]): number => Math.sqrt(ws.reduce((s, w) => s + weight(w), 0));
  const words = telling(message);
  const said = new Set(words);
  const long = size(words);
  const found = titles.flatMap(({ item, words: own }) => {
    const both = own.filter((w) => said.has(w));
    const alike = both.length < 2 ? 0 : both.reduce((s, w) => s + weight(w), 0) / (long * size(own));
    return alike >= ALIKE ? [{ item, alike }] : [];
  });
  return found.sort((a, b) => b.alike - a.alike || a.item.key.localeCompare(b.item.key)).map((f) => f.item);
}

/** SQL: a reminder row `r` whose person, or an agent of theirs, moved its item within the days after the answer named it. */
const ACTED = `exists (select 1 from item_events e where e.item_id = r.item_id and e.at > r.mentioned_at and e.at <= r.mentioned_at + interval '${ACTED_DAYS} days' and (e.actor_id = r.user_id or e.data ->> 'userId' = r.user_id))`;

/** How many a message may carry for a person: fewer once they mostly leave what was named, never none. */
async function room(tx: Db, orgId: string, userId: string): Promise<number> {
  const row = await maybe<{ named: number; acted: number }>(
    tx,
    `select count(*)::int as named, count(*) filter (where acted)::int as acted
       from (select ${ACTED} as acted from chief_reminders r where r.org_id = $1 and r.user_id = $2 and r.mentioned_at < now() - interval '${ACTED_DAYS} days' order by r.mentioned_at desc limit ${JUDGED_AT * 2}) x`,
    [orgId, userId],
  );
  return row && row.named >= JUDGED_AT && row.acted < row.named * ACTED_SHARE ? FEWER : MOST;
}

/** The person's own open work that has not moved in a week, without what was handed to them today or rests. */
const OLD = `
  select i.id, i.key, i.title, i.state, i.state_since as moved, tsvector_to_array(to_tsvector('english', i.title)) as words
    from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
   where i.org_id = $1 and i.class in ('not-started', 'in-progress') and coalesce(k.root, '') not in ('insight', 'proposal')
     and w.area_of is null and w.disabled_at is null
     and ((i.owner_kind = 'user' and i.owner_id = $2) or w.owner_user_id = $2)
     and i.state_since < now() - interval '${OLD_DAYS} days' and (i.claim_until is null or i.claim_until < now())
     and not exists (select 1 from chief_reminders r where r.user_id = $2 and r.item_id = i.id and r.day = $3::date and r.message <> $4)
     and (select count(*) from chief_reminders r where r.user_id = $2 and r.item_id = i.id and r.mentioned_at > now() - interval '${REST_DAYS} days' and not ${ACTED}) < ${LEFT_TIMES}
   order by i.state_since desc limit ${SCAN}`;

/** What Sprout reads of the person's old work with this message; nothing when none is about it, for any chat but the chief's, or for a message the hub wrote. */
export async function oldItemsTold(ctx: AppContext, tx: Db, at: { readonly id: string; readonly org_id: string; readonly user_id: string }, message: string, zone: string): Promise<string | undefined> {
  const q = await maybe<{ text: string; day: string }>(
    tx,
    `select q.text, to_char(now() at time zone $3, 'YYYY-MM-DD') as day from sprout_queue q join sprout_conversation_rows c on c.id = q.conversation_id
      where q.id = $1 and q.conversation_id = $2 and c.day is not null and not q.scheduled and q.resumes is null`,
    [message, at.id, zone],
  );
  if (!q) return undefined;
  const text = quotesToPlainText(q.text).slice(0, WORDS_FROM);
  const old = await tx.query<Open>(OLD, [at.org_id, at.user_id, q.day, message]);
  if (!old.length) return undefined;
  const said = (await tx.query<{ words: string[] }>("select tsvector_to_array(to_tsvector('english', $1)) as words", [text]))[0]!.words;
  // An item the person named is what they talk about, never news to them.
  const near = about(said, old).filter((i) => !new RegExp(`\\b${i.key}\\b`, 'i').test(q.text)).slice(0, MOST * 3);
  if (!near.length) return undefined;
  const p = await personPrincipal(tx, at.user_id);
  if (!p) return undefined;
  const links = await linksFor({ ...ctx, db: tx, dbRead: tx }, p, near.map((i) => i.key));
  const told = near.filter((i) => links.get(i.key)?.kind === 'item').slice(0, await room(tx, at.org_id, at.user_id));
  if (!told.length) return undefined;
  await tx.query('insert into chief_reminders (org_id, user_id, item_id, day, message) select $1, $2, i, $4::date, $5 from unnest($3::text[]) i on conflict do nothing', [at.org_id, at.user_id, told.map((i) => i.id), q.day, message]);
  const day = new Intl.DateTimeFormat('en-US', { timeZone: zone, month: 'long', day: 'numeric' });
  const lines = told.map((i) => `- ${i.key} "${i.title.replace(/\s+/g, ' ').trim()}": ${stateWords(i.state)}, since ${day.format(new Date(i.moved))}.`);
  return `[Open work of this person's own that may be about the same thing. Where one bears on your answer, name it inside the answer in a few words, by its key, with why it matters now. Never list them, never ask about them, and say nothing of one that does not fit.\n${lines.join('\n')}]`;
}

/** Notes which of the old items a message carried its answer named. */
export async function noteNamed(ctx: AppContext, t: { readonly conversationId: string; readonly turn: string; readonly message: string }): Promise<void> {
  try {
    const rows = await ctx.db.query<{ item_id: string; key: string }>('select r.item_id, i.key from chief_reminders r join item_rows i on i.id = r.item_id where r.message = $1 and r.mentioned_at is null', [t.message]);
    if (!rows.length) return;
    const answer = (await answerParts(ctx, t.conversationId, t.turn)).join('\n');
    const named = rows.filter((r) => new RegExp(`\\b${r.key}\\b`).test(answer)).map((r) => r.item_id);
    if (named.length) await ctx.db.query('update chief_reminders set mentioned_at = now() where message = $1 and item_id = any($2::text[]) and mentioned_at is null', [t.message, named]);
  } catch (error) {
    ctx.log.warn('sprout.old-items.failed', { conversationId: t.conversationId, turn: t.turn, error });
  }
}

/** Old items the chief named, and how many of those their people then acted on. */
export interface Reminded {
  readonly mentioned: number;
  readonly acted: number;
}

/** The counts of a month (YYYY-MM) in a zone. */
export async function remindedIn(db: Db, orgId: string, month: string, zone: string): Promise<Reminded> {
  const row = await maybe<Reminded>(
    db,
    `select count(*)::int as mentioned, count(*) filter (where ${ACTED})::int as acted from chief_reminders r
      where r.org_id = $1 and r.mentioned_at >= (($2 || '-01')::timestamp at time zone $3) and r.mentioned_at < ((($2 || '-01')::date + interval '1 month')::timestamp at time zone $3)`,
    [orgId, month, zone],
  );
  return row ?? { mentioned: 0, acted: 0 };
}
