/**
 * What an agent that goes on with an item hears of the answers it waited
 * for: each question answered since a run last took the item up, what was
 * picked and said, and where to look at each picture. A woken session, a
 * builder started again, and a new one all read the same lines.
 */
import { maybe, type Db } from '../db/db.ts';
import { fileAddress } from './answer-pictures.ts';
import { clip } from './notices.ts';
import { headOf, STEP_FOUND } from './question-shape.ts';
import type { EventData, ItemState } from './state.ts';

/** The most answers it names, the newest; the item's history has the rest. */
const ANSWERS = 5;
/** The most of one answer's words it carries: whoever reads it reads the whole on the item. */
const WORDS = 300;

type Answered = Extract<EventData, { type: 'answered' }>;
type Withdrawn = Extract<EventData, { type: 'withdrawn' }>;

/** One answer, in a line: what was asked, what was picked and said, and where to look at its pictures. Values a question asked for are never in it. */
export function lineOf(key: string, asked: string | null, d: Answered): string {
  const what = `"${asked ? clip(headOf(asked), 120) : 'Its question'}"`;
  const words = d.text ? clip(d.text, WORDS) : '';
  if (d.answer === STEP_FOUND) return `The hub found ${what} done${words ? `: ${words}` : '.'}`;
  const picked = d.answer ?? d.picks?.join(', ');
  const said = [picked, words].filter(Boolean).join(picked && /[.!?]$/.test(picked) ? ' ' : '. ');
  const shown = d.files?.length ? `It shows ${d.files.length === 1 ? 'a picture' : `${d.files.length} pictures`}: look at ${d.files.length === 1 ? 'it' : 'them'} first, with vantage_read ${d.files.map((f) => fileAddress(key, f.id)).join(' and ')}.` : '';
  return `${what} was answered${said ? `: ${said}${/[.!?]$/.test(said) ? '' : '.'}` : '.'}${shown ? ` ${shown}` : ''}`;
}

/** The newest words of the question an answer row `e` closed. */
const ASKED_AS = `(select a.data ->> 'text' from item_events a where a.item_id = e.item_id and a.type in ('asked', 'reworded') and coalesce(a.data ->> 'id', a.data ->> 'asked') = e.data ->> 'asked' order by a.position desc limit 1)`;

/** A question taken back, in a line: nobody answers it any more, and why. */
const backLine = (asked: string | null, d: Withdrawn): string => `"${asked ? clip(headOf(asked), 120) : 'Its question'}" was taken back, so nothing waits on it: ${clip(d.note, WORDS)}`;

/** The place in the log where a run last took the item `$1` up. */
const TAKEN_UP = `coalesce((select max(c.position) from item_events c where c.item_id = $1 and c.type = 'claimed'), 0)`;

/** The answers on the item since a run last took it up, and each question someone other than its asker took back, oldest first, a line each. */
export async function answerLines(db: Db, item: { readonly id: string; readonly key: string }): Promise<string[]> {
  const rows = await db.query<{ data: Answered | Withdrawn; asked: string | null }>(
    `select e.data, ${ASKED_AS} as asked
       from item_events e where e.item_id = $1 and e.position > ${TAKEN_UP}
        and (e.type = 'answered' or (e.type = 'withdrawn' and e.actor_kind <> 'system'
          and not exists (select 1 from item_events q where q.item_id = $1 and q.type = 'asked' and q.data ->> 'id' = e.data ->> 'asked' and q.run = e.run)))
      order by e.position desc limit ${ANSWERS}`,
    [item.id],
  );
  return rows.reverse().map((r) => (r.data.type === 'withdrawn' ? backLine(r.asked, r.data) : lineOf(item.key, r.asked, r.data)));
}

/** What its person said as they started the item, until a run takes it up: one that took it up since has read it. */
export async function startWords(db: Db, item: Pick<ItemState, 'id' | 'go'>): Promise<string | undefined> {
  if (!item.go?.words) return undefined;
  return (await maybe(db, `select 1 as one where $2::bigint > ${TAKEN_UP}`, [item.id, item.go.position])) ? item.go.words : undefined;
}

/**
 * The answers to one Sprout conversation's questions on the item, by the
 * runs it asked under, that no message has carried to it yet, oldest
 * first, a line each. `quiet` counts only those given since anything was
 * last sent to it: what a press on its button still owes it.
 */
export async function answersOwed(db: Db, item: { readonly id: string; readonly key: string }, chat: { readonly id: string; readonly runs: readonly string[] }, quiet = false): Promise<string[]> {
  const rows = await db.query<{ data: Answered; asked: string | null }>(
    `select e.data, ${ASKED_AS} as asked
       from item_events e join sprout_conversations c on c.id = $2
      where e.item_id = $1 and e.type = 'answered' and coalesce(e.data ->> 'via', '') <> 'agent' and coalesce(e.data ->> 'when', '') <> 'asked'
        and (e.data ->> 'chat' = c.id or exists (select 1 from item_events q where q.item_id = e.item_id and q.type = 'asked' and q.data ->> 'id' = e.data ->> 'asked' and q.run = any($3::text[])))
        and e.position > coalesce((select max(s.position) from item_events s where s.item_id = $1 and s.type = 'answered' and s.data ->> 'chat' = c.id and s.data ->> 'held' is null), 0)
        and ((e.data ->> 'held' is not null and not $4) or e.at > coalesce(c.sent_at, c.created_at))
      order by e.position desc limit ${ANSWERS}`,
    [item.id, chat.id, [...chat.runs], quiet],
  );
  return rows.reverse().map((r) => lineOf(item.key, r.asked, r.data));
}
