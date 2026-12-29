/** The list of badges (VAN-5102): an entry that nothing could ever earn, or a feature the list forgot. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { shippedCovered } from '../guide/coverage.ts';
import { shippedGuide } from '../guide/shipped.ts';
import { BADGES, NO_BADGE, type Measure } from './catalog.ts';
import { FIRSTS, SET_PAGES } from './firsts.ts';
import { ITEM_RULES } from './item-deeds.ts';
import { earned, type Tally } from './judge.ts';
import { hoursOf, nightOf } from './nights.ts';
import { groupDeeds, GROUPS } from './person-deeds.ts';
import { DOOR_DEEDS } from './did.ts';
import { RECORD_DEEDS } from './records.ts';

const deedsOf = (m: Measure): string[] => ('count' in m ? [m.count] : 'first' in m ? [m.first, m.then] : 'holds' in m ? [m.holds] : 'record' in m ? [RECORD_DEEDS[m.record]] : []);

/** What writes a deed down beside the rule lists: a talk read, a week or a night worked out, a question answered, an act noted where it happens. */
const WRITERS = ['badges/talk-deeds.ts', 'badges/weeks.ts', 'badges/nights.ts', 'badges/refresh.ts', 'badges/hands-on.ts', 'badges/did.ts', 'badges/keep.ts', 'guide/quiz.ts', 'desk/feedback.ts', 'program/since.ts'];

describe('the list of badges', () => {
  test('a badge reads a deed nothing writes, or names a badge or a page that is not there', () => {
    const wrote = WRITERS.map((f) => readFileSync(join(import.meta.dir, '..', f), 'utf8')).join('\n');
    const known = new Set<string>([...GROUPS.flatMap(groupDeeds), ...DOOR_DEEDS, ...ITEM_RULES.map((r) => r.deed)]);
    const read = [...new Set([...FIRSTS.map((f) => f.deed), ...BADGES.flatMap((b) => deedsOf(b.measure))])];
    expect(read.filter((d) => !known.has(d) && !wrote.includes(`'${d}'`))).toEqual([]);
    const ids = [...BADGES, ...FIRSTS].map((b) => b.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    const all = new Set(ids);
    const named = BADGES.flatMap((b) => ('held' in b.measure ? [...b.measure.held, ...(b.measure.gold?.of ?? []), ...(b.measure.any?.of ?? [])] : 'firsts' in b.measure && Array.isArray(b.measure.firsts) ? b.measure.firsts : []));
    expect(named.filter((id) => !all.has(id))).toEqual([]);
    expect(Object.values(SET_PAGES).filter((page) => !shippedGuide().pages.has(page))).toEqual([]);
  });

  test('a level asks for less than the one before it, so it is given out of turn', () => {
    expect(BADGES.filter((b) => b.levels.some((n, i) => n < 1 || n <= (b.levels[i - 1] ?? 0)) || (b.climb && b.levels.length < 3)).map((b) => b.id)).toEqual([]);
  });

  test('a feature ships with no badge, no first, and no reason why', () => {
    const covered = new Set([...BADGES, ...FIRSTS].flatMap((b) => b.features ?? []));
    const shipped = shippedCovered();
    expect(shipped.filter((f) => ['released', 'preview'].includes(f.status) && !covered.has(f.id) && !(f.id in NO_BADGE)).map((f) => f.id)).toEqual([]);
    const ids = new Set(shipped.map((f) => f.id));
    expect([...covered, ...Object.keys(NO_BADGE)].filter((id) => !ids.has(id))).toEqual([]);
  });
});

const at = (iso: string): Date => new Date(iso);
/** `n` things done, an hour apart. */
const done = (n: number): Tally['deeds'] extends ReadonlyMap<string, infer D> ? D : never => Array.from({ length: n }, (_, i) => ({ thing: `t${i}`, at: new Date(Date.UTC(2026, 0, 1, i)), day: '2026-01-01', until: null }));

describe('what a count earns', () => {
  const badge = BADGES.find((b) => b.climb === 'count' && 'count' in b.measure && !b.measure.thing)!;
  const deed = (badge.measure as { readonly count: string }).count;
  const gold = badge.levels[2]!;
  const mine = (a: ReturnType<typeof earned>) => a.filter((x) => x.badge === badge.id).map((x) => [x.round, x.level]);

  test('a new round starts without the press, or the press starts the count over', () => {
    const now = at('2026-12-01T00:00:00Z');
    const deeds = new Map([[deed, done(gold + 1)]]);
    const first = earned({ deeds, presses: [] }, [], now);
    expect(mine(first)).toEqual([[0, 1], [0, 2], [0, 3]]);
    expect(first.find((a) => a.badge === badge.id && a.level === 3)!.at).toEqual(done(gold)[gold - 1]!.at);
    const pressed = at('2026-11-01T00:00:00Z');
    const after = earned({ deeds, presses: [{ badge: badge.id, round: 1, at: pressed }] }, first, now);
    // Its bronze is the gold it was pressed on, from the moment of the press.
    expect(after.filter((a) => a.badge === badge.id)).toMatchObject([{ round: 1, level: 1, at: pressed }]);
  });
});

describe('the night an agent worked through', () => {
  const zone = 'America/Chicago';
  const plain = hoursOf(undefined);
  // 2026-12-04 is a Friday; the hours are Central, six behind UTC.
  const night = (from: string, until: string, hours = plain) => nightOf({ item: 'i', from: at(from), done: at(until) }, hours, zone);

  test('work handed out as the day ends, done in it, or done after the next one began counts as a night', () => {
    expect(night('2026-12-03T22:00:00Z', '2026-12-04T09:00:00Z')).toBe('2026-12-03');
    expect(night('2026-12-03T22:30:00Z', '2026-12-04T09:00:00Z')).toBeUndefined();
    expect(night('2026-12-03T16:00:00Z', '2026-12-03T22:59:00Z')).toBeUndefined();
    expect(night('2026-12-03T22:00:00Z', '2026-12-04T14:00:00Z')).toBeUndefined();
  });

  test('a weekend breaks the night it follows, or a day off begins one', () => {
    expect(night('2026-12-04T20:00:00Z', '2026-12-06T18:00:00Z')).toBe('2026-12-04');
    expect(night('2026-12-05T16:00:00Z', '2026-12-06T09:00:00Z')).toBeUndefined();
    const early = hoursOf({ hours: '6 to 2', days: { fri: 'off' } });
    expect(night('2026-12-03T18:00:00Z', '2026-12-04T18:00:00Z', early)).toBe('2026-12-03');
  });
});
