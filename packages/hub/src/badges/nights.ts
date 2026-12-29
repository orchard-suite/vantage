/**
 * Night work (VAN-5102): work an agent finished, with proof, while its
 * person was off. They handed it out on a working day, at least an hour
 * before their day ended, and did nothing here by their own hand from the
 * end of that day until it was done, before their next working day began. A weekend and a
 * day off are part of the night they follow. The hours are the ones on the
 * person's My week card, else eight to five.
 */
import type { Db } from '../db/db.ts';
import { clockIn } from '../day.ts';
import type { Answers } from '../cards/schema.ts';
import { DAYS } from '../cards/fields.ts';
import { addDays, weekdayOf } from './days.ts';
import type { Kept } from './keep.ts';

export interface Hours {
  /** `HH:MM`, where the person is. */
  readonly open: string;
  readonly shut: string;
  /** Whether they work on a weekday: Monday first. */
  readonly works: readonly boolean[];
}

const PLAIN: Hours = { open: '08:00', shut: '17:00', works: [true, true, true, true, true, false, false] };
const HOUR = 3_600_000;

const clock = (h: number, m: string | undefined): string => `${String(h).padStart(2, '0')}:${m ?? '00'}`;

/** A person's working hours, from their My week card: "8 to 5", "7:30am - 4pm". Words that name no hours leave the plain day. */
export function hoursOf(week: Answers | undefined): Hours {
  const said = typeof week?.['hours'] === 'string' ? /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:to|until|-|–)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(week['hours']) : null;
  const days = week?.['days'];
  const set = days && typeof days === 'object' && !Array.isArray(days) ? days : undefined;
  const works = set && Object.keys(set).length ? DAYS.map((d, i) => (set[d] ? set[d] !== 'off' : PLAIN.works[i]!)) : PLAIN.works;
  const plain = { ...PLAIN, works: works.some(Boolean) ? works : PLAIN.works };
  if (!said) return plain;
  const to24 = (h: number, half: string | undefined): number => (half ? (h % 12) + (half.toLowerCase() === 'pm' ? 12 : 0) : h);
  const from = to24(Number(said[1]), said[3]);
  let to = to24(Number(said[4]), said[6]);
  // "8 to 5" ends in the afternoon.
  if (!said[6] && to <= from) to += 12;
  if (from > 23 || to > 23 || to <= from) return plain;
  return { ...plain, open: clock(from, said[2]), shut: clock(to, said[5]) };
}

/** One piece of work an agent took and finished: when it was last claimed, and when it was done. */
export interface Shift {
  readonly item: string;
  readonly from: Date;
  readonly done: Date;
}

/** The night a shift may belong to, by the clock alone: the day it began on, when it was handed out in time and done before the next working day began. */
export function nightOf(s: Shift, hours: Hours, zone: string): string | undefined {
  const start = clockIn(zone, s.from);
  if (!hours.works[weekdayOf(start.day)]) return undefined;
  // An hour before the day ended, at the latest.
  const hourOn = clockIn(zone, s.from.getTime() + HOUR);
  if (hourOn.day !== start.day || hourOn.clock > hours.shut) return undefined;
  const done = clockIn(zone, s.done);
  if (done.day < start.day || (done.day === start.day && done.clock <= hours.shut)) return undefined;
  let next = addDays(start.day, 1);
  while (!hours.works[weekdayOf(next)]) next = addDays(next, 1);
  return done.day < next || (done.day === next && done.clock < hours.open) ? start.day : undefined;
}

/** What a person did by their own hand: on the hub's own pages, with no agent in it, or in words of theirs to Sprout. */
const LAST_ACT = `select s.item, greatest(
    (select max(e.at) from actor_events x join item_events e on e.position = x.position where x.org_id = $1 and x.actor_id = $2 and x.at > s.since and x.at <= s.done and e.actor_kind = 'person' and e.surface = 'browser' and e.agent_id is null),
    (select max(a.at) from audit a where a.org_id = $1 and split_part(a.who, ' ', 1) = $2 and a.surface not in ('worker', 'system') and a.surface = 'browser' and a.agent is null and a.at > s.since and a.at <= s.done),
    (select max(t.created_at) from sprout_turns t where t.user_id = $2 and t.created_at > s.since and t.created_at <= s.done)) as at
  from unnest($3::text[], $4::timestamptz[], $5::timestamptz[]) as s(item, since, done)`;

/** The nights a person's shifts were done in, the ones already known left out. */
export async function nights(db: Db, orgId: string, userId: string, hours: Hours, zone: string): Promise<Kept[]> {
  const shifts = await db.query<{ item: string; at: Date; until: Date }>(
    "select d.item, d.at, d.until from badge_deeds d where d.user_id = $1 and d.deed = 'shift' and not exists (select 1 from badge_deeds n where n.user_id = $1 and n.deed = 'night' and n.thing = d.item)",
    [userId],
  );
  const dark = shifts.flatMap((s) => {
    const shift = { item: s.item, from: s.at, done: s.until };
    const night = nightOf(shift, hours, zone);
    return night ? [{ ...shift, night }] : [];
  });
  if (!dark.length) return [];
  const acts = new Map((await db.query<{ item: string; at: Date | null }>(LAST_ACT, [orgId, userId, dark.map((d) => d.item), dark.map((d) => d.from), dark.map((d) => d.done)])).map((r) => [r.item, r.at]));
  return dark.flatMap((d) => {
    const act = acts.get(d.item);
    if (act) {
      const last = clockIn(zone, act);
      if (last.day > d.night || last.clock > hours.shut) return [];
    }
    return [{ deed: 'night', thing: d.item, at: d.done, day: d.night }];
  });
}
