/**
 * Which answers of its Playbook a desk kept (VAN-3223): each answer a
 * ticket can show, with how many times it held of how many it was owed, and
 * the tickets behind the count. The talk about how it goes starts from the
 * ones that did not hold.
 */
import type { Db } from '../../db/db.ts';
import { dayOf } from '../../day.ts';
import type { WorkCalendar } from '../../time/working.ts';
import type { NextStep } from '../../tracking/next-step.ts';
import { requestTargets, type RequestTargets, type TargetName } from '../../tracking/targets.ts';
import { wordsOn, type TalkRow } from '../step.ts';
import { waysOf } from './answers.ts';
import type { Answer } from './questions.ts';
import { listed } from './words.ts';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** The most tickets one look reads. */
const MOST = 2_000;

/** One answer as its tickets kept it: an item for each time it was owed. */
export interface Tally {
  readonly kept: readonly string[];
  readonly missed: readonly string[];
}

/** The questions a ticket answers for: a first answer, a solve, the next word, and asking a quiet customer again. */
export const COUNTED = ['answer', 'solve', 'hears', 'chase'] as const;
export type Counted = (typeof COUNTED)[number];

/** A step a desk chose on a ticket, or the end of the ticket there. */
interface Turn {
  readonly item_id: string;
  readonly position: string | number;
  readonly at: Date;
  readonly step: NextStep | null;
}

/** How one chosen step went: kept, missed, or neither, as when the customer spoke first. */
function wentOf(t: Turn & { readonly step: NextStep }, rest: readonly { readonly at: number; readonly theirs: boolean }[], cal: WorkCalendar, now: number): 'kept' | 'missed' | undefined {
  const by = Date.parse(t.step.at);
  // A customer who went quiet is asked again within a working day of the time set.
  const until = t.step.what === 'write' ? by : (cal.after(by, cal.dayHours * HOUR_MS) ?? by + DAY_MS);
  const first = rest[0];
  if (first?.theirs && first.at <= (t.step.what === 'write' ? by : until)) return undefined;
  if (first && !first.theirs && first.at <= until) return t.step.what === 'wait' && first.at < by ? undefined : 'kept';
  return until <= now ? 'missed' : undefined;
}

/** What these desks kept between two moments, each desk's own. */
export async function keptOn(db: Db, orgId: string, desks: readonly string[], from: number, now = Date.now()): Promise<ReadonlyMap<string, Readonly<Record<Counted, Tally>>>> {
  const out = new Map(desks.map((id) => [id, Object.fromEntries(COUNTED.map((q) => [q, { kept: [] as string[], missed: [] as string[] }])) as Record<Counted, { kept: string[]; missed: string[] }>]));
  if (!desks.length) return out;
  const [ways, rows] = await Promise.all([
    waysOf(db, orgId, desks),
    db.query<{ id: string; workspace_id: string }>(`select i.id, i.workspace_id from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.workspace_id = any($2::text[]) and k.root = 'request' and i.asker_id is not null and (i.updated_at >= $3 or i.class not in ('done', 'parked')) order by i.updated_at desc limit ${MOST}`, [orgId, [...desks], new Date(from)]),
  ]);
  const ids = rows.map((r) => r.id);
  if (!ids.length) return out;
  const [targets, words, turns] = await Promise.all([
    requestTargets(db, orgId, ids, now, ways),
    wordsOn(db, ids),
    db.query<Turn>("select e.item_id, e.position, e.at, case when e.type = 'next' then e.data -> 'step' end as step from item_events e where e.item_id = any($1::text[]) and (e.type = 'next' or (e.type = 'moved' and e.data ->> 'class' in ('done', 'parked')) or (e.type = 'rekinded' and e.data ? 'workspaceId')) order by e.position", [ids]),
  ]);
  const by = <T extends { readonly item_id: string }>(all: readonly T[]): ReadonlyMap<string, readonly T[]> => {
    const of = new Map<string, T[]>();
    for (const x of all) of.set(x.item_id, [...(of.get(x.item_id) ?? []), x]);
    return of;
  };
  const [said, chose] = [by<TalkRow>(words), by(turns)];
  for (const { id, workspace_id } of rows) {
    const t = out.get(workspace_id)!;
    const add = (q: Counted, went: 'kept' | 'missed' | undefined): void => void (went && t[q][went].push(id));
    for (const [q, what] of [['answer', 'answer'], ['solve', 'resolve']] as const) add(q, targetWent(targets.get(id), what, from));
    const own = chose.get(id) ?? [];
    const spoke = [...(said.get(id) ?? []).map((w) => ({ position: Number(w.position), at: +w.at, theirs: w.theirs === true })), ...own.filter((x) => !x.step).map((x) => ({ position: Number(x.position), at: +x.at, theirs: false }))].sort((a, b) => a.position - b.position);
    for (const x of own) {
      if (!x.step || Date.parse(x.step.at) < from) continue;
      // A reply and the step it ends with are one act, so the next word is the one after both.
      const rest = spoke.filter((w) => w.position > Number(x.position));
      add(x.step.what === 'write' ? 'hears' : 'chase', wentOf({ ...x, step: x.step }, rest, ways.get(workspace_id)!.calendar, now));
    }
  }
  return out;
}

/** How a promised time ended, when it did inside the window. */
function targetWent(t: RequestTargets | undefined, what: TargetName, from: number): 'kept' | 'missed' | undefined {
  const x = t?.targets.find((y) => y.what === what);
  if (!x || (x.state !== 'met' && x.state !== 'missed') || (x.ended ?? x.due ?? 0) < from) return undefined;
  return x.state === 'met' ? 'kept' : 'missed';
}

/** How many times an answer must have been owed before it says anything, and the share that counts as kept. */
const ENOUGH = 3;
const HELD = 0.9;
const GAPS: Readonly<Record<Counted, (missed: string) => string>> = {
  answer: (n) => `${n} first answers went out late`,
  solve: (n) => `${n} tickets were solved late`,
  hears: (n) => `${n} next words came later than we said`,
  chase: (n) => `${n} quiet customers were not asked again in time`,
};
const COUNT = ['', 'One thing is', 'Two things are', 'Three things are', 'Four things are'];

/** What to talk about, from the answers that did not hold. */
export function agendaOf(t: Readonly<Record<Counted, Tally>> | undefined): string {
  const owed = COUNTED.map((q) => ({ q, missed: t?.[q].missed.length ?? 0, of: (t?.[q].missed.length ?? 0) + (t?.[q].kept.length ?? 0) })).filter((x) => x.of >= ENOUGH);
  const gaps = owed.filter((x) => (x.of - x.missed) / x.of < HELD).map((x) => GAPS[x.q](`${x.missed} of ${x.of}`));
  if (gaps.length) return `${COUNT[gaps.length]} ready: ${listed(gaps)}.`;
  return owed.length ? 'Nothing is off. What your tickets can show was kept in the last 30 days.' : 'Your tickets say too little yet. What the desk did not keep shows here before the day.';
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const plus = (day: string, n: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** The day of the next talk, by the answer to when it is; none where there is none. Every second week counts from the day it was decided. */
export function talkDay(a: Answer, decided: string | undefined, now = Date.now()): string | undefined {
  const want = WEEKDAYS.indexOf(a.with['day'] ?? 'wed');
  const from = (day: string): string => plus(day, (want - new Date(`${day}T12:00:00Z`).getUTCDay() + 7) % 7);
  const today = dayOf(now);
  if (a.pick[0] === 'month') {
    const first = from(`${today.slice(0, 7)}-01`);
    return first >= today ? first : from(`${plus(`${today.slice(0, 7)}-28`, 5).slice(0, 7)}-01`);
  }
  if (a.pick[0] !== 'two-weeks') return undefined;
  let day = from(dayOf(decided ?? now));
  while (day < today) day = plus(day, 14);
  return day;
}
