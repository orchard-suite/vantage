/**
 * The next step of every open ticket (VAN-3094 point 9): what the desk owes
 * it and by when, so none is ever left with nothing to do and nobody to do
 * it. The team's own choice stands first (tracking/next-step.ts); where
 * nobody chose, it is worked out from who spoke last. Nothing of it is kept.
 */
import type { Db } from '../db/db.ts';
import type { WorkCalendar } from '../time/working.ts';
import { ASK_AGAIN, FOLLOW_HEAD, SOLVED_HEAD } from '../tracking/hub-questions.ts';
import type { StandingStep } from '../tracking/next-step.ts';
import { AUDIENCE_NOW, UNRETRACTED } from '../tracking/note-sql.ts';
import type { ItemState } from '../tracking/state.ts';
import { spanOf, type DeskRules } from './rules.ts';

/** Who spoke last on a ticket, and when. */
export interface Talk {
  /** The newest word from outside the team: whoever asked, or someone the team wrote to by mail. */
  readonly theirs?: { readonly at: number; /** The first they said since the team last wrote. */ readonly since: number; /** The address of someone outside the ticket, when it was theirs. */ readonly outside?: string };
  /** The newest word a person on the team said to whoever asked. */
  readonly ours?: { readonly at: number; readonly by: string };
  /** How many words the team said since the newest from outside it. */
  readonly tries: number;
  /** How long the team has waited on whoever asked, while it does. */
  readonly waits?: Waits;
}

/** The team's wait on whoever asked: for an answer to a question, or a word it said it waits for. Their own word ends it. */
export interface Waits {
  readonly since: number;
  /** The team's newest word to them in it, or the moment someone threw a follow-up away: the next one counts from here. */
  readonly from: number;
  /** How many times the team asked again. */
  readonly again: number;
  /** How many more the owner allowed after the last one brought nothing. */
  readonly more: number;
}

export interface StepFacts {
  readonly created: number;
  readonly cls: ItemState['class'];
  readonly next: StandingStep | null;
  /** When the question that waits on whoever asked was asked. */
  readonly asked?: number | undefined;
  readonly talk: Talk | undefined;
  readonly high: boolean;
  /** Work it became is still open, so silence never closes it. */
  readonly working: boolean;
}

export interface Step {
  /**
   * `first`: nobody has answered yet. `reply`: the customer wrote last.
   * `write`: the desk wrote last and owes the next word. `wait`: the
   * customer has the next word. `chase`: they were to answer by now.
   */
  readonly what: 'first' | 'reply' | 'write' | 'wait' | 'chase';
  readonly at: number;
  /** On a `wait` and a `chase`: what the desk does when it runs out. It asks again until its tries are up, then it calls or the ticket closes, as its Playbook says, or its owner decides, as its type says. */
  readonly then?: 'ask' | 'call' | 'close' | 'owner';
  /** Someone on the desk set this time, and who. */
  readonly said?: { readonly by: string | null };
}

/** Where no day is ever worked, a step has no time to run to and is owed at once. */
const due = (cal: WorkCalendar, from: number, ms: number): number => cal.after(from, ms) ?? from;

export function stepOf(f: StepFacts, rules: DeskRules, cal: WorkCalendar, now: number): Step {
  const { theirs, ours, waits: w } = f.talk ?? {};
  const again = w ? w.again - w.more : Math.max(0, (f.talk?.tries ?? 0) - 1);
  const then = again < rules.tries ? 'ask' : rules.closes === 'owner' ? 'owner' : rules.closes === 'called' && !f.next?.called ? 'call' : f.working || rules.closes === 'never' ? 'ask' : 'close';
  const waits = (at: number, said?: Step['said']): Step => ({ what: at > now ? 'wait' : 'chase', at, then, ...(said ? { said } : {}) });
  const chased = (from: number): number => due(cal, from, spanOf(rules.chase, f.high));
  if (f.next) {
    const [at, since] = [Date.parse(f.next.at), Date.parse(f.next.since)];
    if (f.next.what === 'write') return { what: 'write', at, said: { by: f.next.by } };
    // A word said since the team set that time starts the wait again.
    const later = w && w.from > since ? chased(w.from) : at;
    return later > at ? waits(later) : waits(at, { by: f.next.by });
  }
  // A question waits on them until they say something, and again once the team wrote back.
  if (f.asked !== undefined && !(theirs && theirs.at > f.asked && theirs.at > (ours?.at ?? 0))) return waits(chased(Math.max(f.asked, ours?.at ?? 0, w?.from ?? 0)));
  if (!ours && (!theirs || f.asked === undefined)) return { what: 'first', at: due(cal, f.created, spanOf(rules.reply, f.high)) };
  if (!ours || (theirs && theirs.at > ours.at)) return { what: 'reply', at: due(cal, theirs!.at, spanOf(rules.reply, f.high)) };
  return { what: 'write', at: due(cal, ours.at, spanOf(f.cls === 'in-progress' ? rules.underWay : rules.word, f.high)) };
}

/** One word said between a desk and whoever asked. */
export interface TalkRow {
  readonly item_id: string;
  readonly position: string | number;
  readonly at: Date;
  readonly actor_id: string | null;
  readonly theirs: boolean;
  readonly outside: string | null;
  /** The ticket was set under way, and nobody wrote a word. */
  readonly silent: boolean;
}

/** SQL: every word said between the desk and whoever asked on the tickets in $1. */
const WORDS = `select w.item_id, w.position, w.at, w.actor_id, w.theirs, w.outside, w.type = 'moved' and not w.theirs and w.data ->> 'audience' is distinct from 'public' as silent from (
       select e.item_id, e.position, e.at, e.type, e.data, e.actor_id, e.actor_kind, e.data ->> 'outside' as outside, i.asker_id,
              e.type in ('noted', 'answered', 'moved') and (e.data ? 'mailed' or e.data ? 'outside'
                or ((e.actor_id = i.asker_id or i.askers ? coalesce(e.actor_id, '')) and (i.owner_kind = 'user' and i.owner_id = e.actor_id) is not true)) as theirs
         from item_events e join item_rows i on i.id = e.item_id
        where e.item_id = any($1::text[]) and e.type in ('noted', 'answered', 'moved', 'asked', 'note-audience')) w
      where w.theirs or (w.actor_kind = 'person' and (
          -- A draft is said when a person sends it, and by them.
          (w.type = 'note-audience' and w.data ? 'sent')
          or (w.type = 'noted' and not w.data ? 'draft' and coalesce(${AUDIENCE_NOW('w')}, w.data ->> 'audience') = 'public' and ${UNRETRACTED('w', '$1')})
          or (w.type = 'moved' and (w.data ->> 'audience' = 'public' or w.data ->> 'class' = 'in-progress'))
          or (w.type = 'asked' and w.data -> 'to' @> jsonb_build_array(jsonb_build_object('kind', 'user', 'id', w.asker_id)))))`;

/** Every word said between the desk and whoever asked on these tickets, the oldest first. A ticket someone filed for themselves and owns is talked about by its team alone. */
export const wordsOn = (db: Db, ids: readonly string[]): Promise<readonly TalkRow[]> => db.query<TalkRow>(`${WORDS} order by w.position`, [[...ids]]);

/** What starts, ends, or stretches a wait on whoever asked; null on a word. */
type WaitAct = 'question' | 'settled' | 'allowed' | 'wait' | 'write' | 'dropped' | 'over';

/**
 * SQL: what moves the wait on whoever asked, beside the words: a question
 * put to them, its end, one more follow-up its owner allowed, what the team
 * said it does next, and a follow-up a person threw away.
 */
const ACTS = `select e.item_id, e.position, e.at, null::text, false, null::text, false, a.act, coalesce(e.data ->> 'id', e.data ->> 'asked') as ref
       from item_events e join item_rows i on i.id = e.item_id
       cross join lateral (select case e.type
         when 'asked' then case when e.data -> 'to' @> jsonb_build_array(jsonb_build_object('kind', 'user', 'id', i.asker_id)) and not (e.data ->> 'by' is null and coalesce(e.data ->> 'header', '') = $2) then 'question' end
         when 'answered' then case when e.data ->> 'answer' = $4 and exists (select 1 from item_events q where q.item_id = e.item_id and q.type = 'asked' and q.data ->> 'id' = e.data ->> 'asked' and q.data ->> 'header' = $3 and q.data ->> 'by' is null) then 'allowed' else 'settled' end
         when 'withdrawn' then 'settled'
         when 'next' then e.data -> 'step' ->> 'what'
         when 'rekinded' then case when e.data ? 'workspaceId' then 'write' end
         when 'moved' then case when e.data ->> 'class' in ('done', 'parked') then 'over' end
         when 'note-retracted' then case when e.actor_kind = 'person' and exists (select 1 from item_events n where n.item_id = e.item_id and n.position = (e.data ->> 'note')::bigint and n.data ? 'follow') then 'dropped' end
       end as act) a
      where e.item_id = any($1::text[]) and e.type in ('asked', 'answered', 'withdrawn', 'next', 'rekinded', 'moved', 'note-retracted') and a.act is not null`;

interface ActRow extends TalkRow {
  readonly act: WaitAct | null;
  /** The question it asks or settles. */
  readonly ref: string | null;
}

/** One ticket's talk as its log is read, with what the wait on whoever asked rests on. */
interface Reading {
  talk: Talk;
  readonly open: Set<string>;
  waiting: boolean;
}

function heard(r: Reading, e: ActRow): void {
  const at = +e.at;
  const { waits, ...rest } = r.talk;
  const wait = (w: Waits | undefined): void => void (r.talk = { ...rest, ...(w && (r.open.size || r.waiting) ? { waits: w } : {}) });
  if (e.act === null && e.theirs) {
    r.waiting = false;
    r.talk = { ...(rest.ours ? { ours: rest.ours } : {}), theirs: { at, since: rest.tries === 0 && rest.theirs ? rest.theirs.since : at, ...(e.outside ? { outside: e.outside } : {}) }, tries: 0 };
  } else if (e.act === null) {
    r.talk = { ...rest, ours: { at, by: e.actor_id! }, tries: rest.tries + 1, ...(waits ? { waits: { ...waits, from: at, again: waits.again + 1 } } : r.open.size ? { waits: { since: at, from: at, again: 0, more: 0 } } : {}) };
  } else if (e.act === 'question' || e.act === 'wait') {
    if (e.act === 'question') r.open.add(e.ref!);
    else r.waiting = true;
    wait(waits ? { ...waits, from: at } : { since: at, from: at, again: 0, more: 0 });
  } else if (e.act === 'allowed') wait(waits && { ...waits, more: waits.more + 1 });
  else if (e.act === 'dropped') wait(waits && { ...waits, from: at });
  else {
    if (e.act === 'settled') r.open.delete(e.ref!);
    else r.waiting = false;
    if (e.act === 'over') r.open.clear();
    wait(waits);
  }
}

/** Who spoke last on each of these tickets, and how long its team has waited on whoever asked, in one read of their logs. */
export async function talkOn(db: Db, ids: readonly string[]): Promise<ReadonlyMap<string, Talk>> {
  // What an answer settles is read before its words, and what a word starts after them.
  const rows = ids.length ? await db.query<ActRow>(`select * from (select x.*, null::text as act, null::text as ref from (${WORDS}) x union all ${ACTS}) t order by t.position, case when t.act in ('settled', 'over') then 0 when t.act is null then 1 else 2 end`, [[...ids], SOLVED_HEAD, FOLLOW_HEAD, ASK_AGAIN]) : [];
  const out = new Map<string, Reading>();
  for (const e of rows) {
    const r = out.get(e.item_id) ?? { talk: { tries: 0 }, open: new Set<string>(), waiting: false };
    heard(r, e);
    out.set(e.item_id, r);
  }
  return new Map([...out].map(([id, r]) => [id, r.talk]));
}
