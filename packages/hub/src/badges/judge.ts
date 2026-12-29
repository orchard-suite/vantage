/**
 * What a person's deeds add up to (VAN-5101). Each badge reads one count,
 * run, or set of other badges; each level it reaches is given once, with
 * the count it asked for and the moment that count was reached. Giving is
 * all this does: a level once given is never looked at again, so undone
 * work or a changed rule takes nothing back.
 */
import type { Db } from '../db/db.ts';
import { BADGES, type Badge, type Measure, type RecordName } from './catalog.ts';
import { FIRSTS } from './firsts.ts';
import { isMetal, roundOf } from './ladder.ts';
import { RECORD_DEEDS, steps, type Done, type Step } from './records.ts';

export interface Level {
  readonly badge: string;
  readonly round: number;
  readonly level: number;
}
export interface Award extends Level {
  readonly need: number;
  readonly at: Date;
}

const keyOf = (l: Level): string => `${l.badge}\n${l.round}\n${l.level}`;

/** How far a person is on one badge, and when they reached any count on the way. */
export interface Progress {
  readonly count: number;
  /** When the count reached `n`; undefined when it has not. */
  readonly at: (n: number) => Date | undefined;
}

const NONE: Progress = { count: 0, at: () => undefined };
/** The moments a set of things happened, first to last, as a count. */
const counted = (times: readonly Date[]): Progress => {
  const sorted = [...times].sort((a, b) => a.getTime() - b.getTime());
  return { count: sorted.length, at: (n) => sorted[n - 1] };
};
const recorded = (s: readonly Step[]): Progress => ({ count: s.at(-1)?.value ?? 0, at: (n) => s.find((x) => x.value >= n)?.at });
const later = (...times: readonly (Date | undefined)[]): Date | undefined => (times.some((t) => !t) ? undefined : new Date(Math.max(...times.map((t) => t!.getTime()))));

/** A person's deeds as the badges read them: the moment each thing was first done, by deed. */
export interface Tally {
  /** For each deed, the moment of each different thing, first to last. */
  readonly deeds: ReadonlyMap<string, readonly Done[]>;
  readonly presses: readonly { readonly badge: string; readonly round: number; readonly at: Date }[];
}

const BY_ID = new Map(BADGES.map((b) => [b.id, b]));

/** One badge's progress. `held` is every level given so far, which the badges about badges read. */
export function progress(badge: Badge, tally: Tally, held: ReadonlyMap<string, Award>, now: Date): Progress {
  const m: Measure = badge.measure;
  const of = (deed: string): readonly Done[] => tally.deeds.get(deed) ?? [];
  if ('count' in m) return counted((m.thing ? of(m.count).filter((d) => d.thing === m.thing) : of(m.count)).map((d) => d.at));
  if ('first' in m) {
    const first = counted(of(m.first).map((d) => d.at)).at(1);
    if (!first) return NONE;
    const then = counted(of(m.then).map((d) => d.at));
    return { count: Math.max(1, then.count), at: (n) => (n === 1 ? first : later(first, then.at(n))) };
  }
  if ('holds' in m) {
    const times = m.things.map((t) => of(m.holds).find((d) => d.thing === t)?.at);
    return { count: times.every(Boolean) ? 1 : 0, at: () => later(...times) };
  }
  if ('record' in m) return recorded(steps(m.record, of(RECORD_DEEDS[m.record]), now));
  if ('firsts' in m) {
    const which = FIRSTS.filter((f) => m.firsts === 'all' || (typeof m.firsts === 'string' ? f.set === m.firsts : m.firsts.includes(f.id)));
    return counted(which.flatMap((f) => held.get(keyOf({ badge: f.id, round: 0, level: 1 }))?.at ?? []));
  }
  const at = (id: string, level: number): Date | undefined => held.get(keyOf({ badge: id, round: 0, level }))?.at;
  if ('held' in m) {
    const golds = m.gold ? counted(BADGES.filter((b) => b.id !== badge.id && isMetal(b) && (m.gold!.of ? m.gold!.of.includes(b.id) : b.part === m.gold!.part)).flatMap((b) => at(b.id, 3) ?? [])) : NONE;
    const some = m.any ? counted(m.any.of.flatMap((id) => at(id, 1) ?? [])) : NONE;
    const done = later(...m.held.map((id) => at(id, 1)), ...(m.gold ? [golds.at(m.gold.need)] : []), ...(m.any ? [some.at(m.any.need)] : []));
    return { count: done ? 1 : 0, at: () => done };
  }
  if (m.about === 'presses') return counted(tally.presses.map((p) => p.at));
  if (m.about === 'third-star') return counted(tally.presses.filter((p) => p.round === 3).map((p) => p.at));
  const level = m.about === 'held' ? 1 : m.about === 'silver' ? 2 : 3;
  return counted([...held.values()].filter((a) => a.round === 0 && a.level === level && (level === 1 || isMetal(BY_ID.get(a.badge) ?? BADGES[0]!))).map((a) => a.at));
}

/** Everything a person's deeds have earned that they do not hold yet. */
export function earned(tally: Tally, holds: readonly Award[], now: Date): Award[] {
  const held = new Map(holds.map((a) => [keyOf(a), a]));
  const out: Award[] = [];
  const give = (a: Award): void => {
    if (held.has(keyOf(a))) return;
    held.set(keyOf(a), a);
    out.push(a);
  };
  for (const f of FIRSTS) {
    const at = counted((tally.deeds.get(f.deed) ?? []).map((d) => d.at)).at(1);
    if (at) give({ badge: f.id, round: 0, level: 1, need: 1, at });
  }
  // A program's own guide gives its badge in the program's name.
  for (const d of tally.deeds.get('program-guide') ?? []) give({ badge: `program-graduate:${d.thing}`, round: 0, level: 1, need: 1, at: d.at });
  const pressed = new Map(tally.presses.map((p) => [`${p.badge}\n${p.round}`, p.at]));
  const judge = (badge: Badge): void => {
    if (badge.retired) return;
    const p = progress(badge, tally, held, now);
    for (let round = 0; ; round++) {
      const since = round ? pressed.get(`${badge.id}\n${round}`) : new Date(0);
      if (!since) return;
      roundOf(badge, round).forEach((need, i) => {
        const at = p.count >= need ? p.at(need) : undefined;
        if (at) give({ badge: badge.id, round, level: i + 1, need, at: at > since ? at : since });
      });
    }
  };
  const about = (b: Badge): boolean => 'about' in b.measure || 'held' in b.measure || 'firsts' in b.measure;
  BADGES.filter((b) => !about(b) && b.id !== 'program-graduate').forEach(judge);
  // One badge about badges may complete another, so they are looked at until none gives more.
  for (let before = -1; before !== out.length; ) {
    before = out.length;
    BADGES.filter(about).forEach(judge);
  }
  return out;
}

/** The deeds the badges read, and each one a record needs whole. */
const READ = [...new Set([...FIRSTS.map((f) => f.deed), ...BADGES.flatMap((b) => ('count' in b.measure ? [b.measure.count] : 'first' in b.measure ? [b.measure.first, b.measure.then] : 'holds' in b.measure ? [b.measure.holds] : 'record' in b.measure ? [RECORD_DEEDS[b.measure.record as RecordName]] : []))])];

/** A person's deeds and presses, as the badges read them. */
export async function tallyOf(db: Db, userId: string): Promise<Tally> {
  const [rows, presses] = await Promise.all([
    db.query<{ deed: string; thing: string; at: Date; day: string; until: Date | null }>(
      'select deed, thing, min(at) as at, (array_agg(day order by at))[1]::text as day, max(until) as until from badge_deeds where user_id = $1 and deed = any($2::text[]) group by deed, thing',
      [userId, READ],
    ),
    db.query<{ badge: string; round: number; at: Date }>('select badge, round, pressed_at as at from badge_presses where user_id = $1', [userId]),
  ]);
  const deeds = new Map<string, Done[]>();
  for (const r of rows) {
    const held = deeds.get(r.deed);
    if (held) held.push(r);
    else deeds.set(r.deed, [r]);
  }
  return { deeds, presses };
}

export async function awardsOf(db: Db, userId: string): Promise<Award[]> {
  return db.query<Award>('select badge, round, level, need, earned_at as at from badge_awards where user_id = $1', [userId]);
}

/** Gives a person everything they earned and do not hold; answers what was new. */
export async function judge(db: Db, orgId: string, userId: string, now = new Date()): Promise<Award[]> {
  const [tally, holds] = await Promise.all([tallyOf(db, userId), awardsOf(db, userId)]);
  const fresh = earned(tally, holds, now);
  if (!fresh.length) return [];
  return db.query<Award>(
    `insert into badge_awards (org_id, user_id, badge, round, level, need, earned_at)
       select $1, $2, x.* from unnest($3::text[], $4::int[], $5::int[], $6::int[], $7::timestamptz[]) as x on conflict do nothing returning badge, round, level, need, earned_at as at`,
    [orgId, userId, fresh.map((f) => f.badge), fresh.map((f) => f.round), fresh.map((f) => f.level), fresh.map((f) => f.need), fresh.map((f) => f.at)],
  );
}
