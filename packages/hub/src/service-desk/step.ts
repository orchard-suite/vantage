/**
 * The next step of every open ticket (VAN-3094 point 9): what the desk owes
 * it and by when, so none is ever left with nothing to do and nobody to do
 * it. The team's own choice stands first (tracking/next-step.ts); where
 * nobody chose, it is worked out from who spoke last. Nothing of it is kept.
 */
import type { Db } from '../db/db.ts';
import type { WorkCalendar } from '../time/working.ts';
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
  /** On a `wait` and a `chase`: what the desk does when it runs out. It asks again until its tries are up, then it calls or the ticket closes, as its Playbook says. */
  readonly then?: 'ask' | 'call' | 'close';
  /** Someone on the desk set this time, and who. */
  readonly said?: { readonly by: string | null };
}

/** Where no day is ever worked, a step has no time to run to and is owed at once. */
const due = (cal: WorkCalendar, from: number, ms: number): number => cal.after(from, ms) ?? from;

export function stepOf(f: StepFacts, rules: DeskRules, cal: WorkCalendar, now: number): Step {
  const then = (f.talk?.tries ?? 0) <= rules.tries ? 'ask' : rules.closes === 'called' && !f.next?.called ? 'call' : f.working || rules.closes === 'never' ? 'ask' : 'close';
  const waits = (at: number, said?: Step['said']): Step => ({ what: at > now ? 'wait' : 'chase', at, then, ...(said ? { said } : {}) });
  if (f.next) return f.next.what === 'wait' ? waits(Date.parse(f.next.at), { by: f.next.by }) : { what: 'write', at: Date.parse(f.next.at), said: { by: f.next.by } };
  if (f.asked !== undefined) return waits(due(cal, f.asked, spanOf(rules.chase, f.high)));
  const { theirs, ours } = f.talk ?? {};
  if (!ours) return { what: 'first', at: due(cal, f.created, spanOf(rules.reply, f.high)) };
  if (theirs && theirs.at > ours.at) return { what: 'reply', at: due(cal, theirs.at, spanOf(rules.reply, f.high)) };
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

/** Every word said between the desk and whoever asked on these tickets, the oldest first. A ticket someone filed for themselves and owns is talked about by its team alone. */
export const wordsOn = (db: Db, ids: readonly string[]): Promise<readonly TalkRow[]> =>
  db.query<TalkRow>(
    `select w.item_id, w.position, w.at, w.actor_id, w.theirs, w.outside, w.type = 'moved' and not w.theirs and w.data ->> 'audience' is distinct from 'public' as silent from (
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
          or (w.type = 'asked' and w.data -> 'to' @> jsonb_build_array(jsonb_build_object('kind', 'user', 'id', w.asker_id)))))
      order by w.position`,
    [[...ids]],
  );

/** Who spoke last on each of these tickets, in one read of their logs. */
export async function talkOn(db: Db, ids: readonly string[]): Promise<ReadonlyMap<string, Talk>> {
  const rows = ids.length ? await wordsOn(db, ids) : [];
  const out = new Map<string, Talk>();
  for (const r of rows) {
    const had = out.get(r.item_id) ?? { tries: 0 };
    out.set(r.item_id, r.theirs ? { ...(had.ours ? { ours: had.ours } : {}), theirs: { at: +r.at, since: had.tries === 0 && had.theirs ? had.theirs.since : +r.at, ...(r.outside ? { outside: r.outside } : {}) }, tries: 0 } : { ...had, ours: { at: +r.at, by: r.actor_id! }, tries: had.tries + 1 });
  }
  return out;
}
