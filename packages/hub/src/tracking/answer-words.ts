/**
 * What an agent that goes on with an item hears of the answers it waited
 * for: each question answered since a run last took the item up, what was
 * picked and said, and where to look at each picture. A woken session, a
 * builder started again, and a new one all read the same lines.
 */
import type { Db } from '../db/db.ts';
import { fileAddress } from './answer-pictures.ts';
import { clip } from './notices.ts';
import { headOf, STEP_FOUND } from './question-shape.ts';
import type { EventData } from './state.ts';

/** The most answers it names, the newest; the item's history has the rest. */
const ANSWERS = 5;
/** The most of one answer's words it carries: whoever reads it reads the whole on the item. */
const WORDS = 300;

type Answered = Extract<EventData, { type: 'answered' }>;

function lineOf(key: string, asked: string | null, d: Answered): string {
  const what = `"${asked ? clip(headOf(asked), 120) : 'Its question'}"`;
  const words = d.text ? clip(d.text, WORDS) : '';
  if (d.answer === STEP_FOUND) return `The hub found ${what} done${words ? `: ${words}` : '.'}`;
  const picked = d.answer ?? d.picks?.join(', ');
  const said = [picked, words].filter(Boolean).join(picked && /[.!?]$/.test(picked) ? ' ' : '. ');
  const shown = d.files?.length ? `It shows ${d.files.length === 1 ? 'a picture' : `${d.files.length} pictures`}: look at ${d.files.length === 1 ? 'it' : 'them'} first, with vantage_read ${d.files.map((f) => fileAddress(key, f.id)).join(' and ')}.` : '';
  return `${what} was answered${said ? `: ${said}${/[.!?]$/.test(said) ? '' : '.'}` : '.'}${shown ? ` ${shown}` : ''}`;
}

/** The answers on the item since a run last took it up, oldest first, a line each. */
export async function answerLines(db: Db, item: { readonly id: string; readonly key: string }): Promise<string[]> {
  const rows = await db.query<{ data: Answered; asked: string | null }>(
    `select e.data, (select a.data ->> 'text' from item_events a where a.item_id = e.item_id and a.type in ('asked', 'reworded') and coalesce(a.data ->> 'id', a.data ->> 'asked') = e.data ->> 'asked' order by a.position desc limit 1) as asked
       from item_events e where e.item_id = $1 and e.type = 'answered'
        and e.position > coalesce((select max(c.position) from item_events c where c.item_id = $1 and c.type = 'claimed'), 0)
      order by e.position desc limit ${ANSWERS}`,
    [item.id],
  );
  return rows.reverse().map((r) => lineOf(item.key, r.asked, r.data));
}
