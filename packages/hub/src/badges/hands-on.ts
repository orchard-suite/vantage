/**
 * Doing what a guide page teaches, after reading it and getting one of its
 * questions right (VAN-5102). A page teaches its features; the badges and
 * firsts that cover those features name the deeds that show them done.
 */
import type { Db } from '../db/db.ts';
import { shippedGuide, SHIPPED_KEY } from '../guide/shipped.ts';
import { BADGES, type Measure } from './catalog.ts';
import { FIRSTS } from './firsts.ts';
import type { Kept } from './keep.ts';
import { RECORD_DEEDS } from './records.ts';

/** The deeds a measure reads; a badge about other badges reads none. */
export const deedsOf = (m: Measure): readonly string[] => ('count' in m ? [m.count] : 'first' in m ? [m.first, m.then] : 'holds' in m ? [m.holds] : 'record' in m ? [RECORD_DEEDS[m.record]] : []);

/** The deeds of the firsts a badge counts; one that counts all of them teaches nothing in particular. */
const firstsOf = (m: Measure): readonly string[] => ('firsts' in m && m.firsts !== 'all' ? FIRSTS.filter((f) => (typeof m.firsts === 'string' ? f.set === m.firsts : m.firsts.includes(f.id))).map((f) => f.deed) : []);

let held: ReadonlyMap<string, readonly string[]> | undefined;

/** The deeds that do what each page teaches. Learning is not doing, so what a quiz notes is left out. */
export function taughtBy(): ReadonlyMap<string, readonly string[]> {
  if (held) return held;
  const out = new Map<string, readonly string[]>();
  for (const page of shippedGuide().pages.values()) {
    const covers = (features: readonly string[] | undefined): boolean => features?.some((f) => page.features.includes(f)) ?? false;
    const deeds = new Set([
      ...BADGES.filter((b) => b.shape !== 'seal' && covers(b.features)).flatMap((b) => [...deedsOf(b.measure), ...firstsOf(b.measure)]),
      ...FIRSTS.filter((f) => covers(f.features) || ('at' in f.start && f.start.at.split('#')[0] === `/guide/${page.id}`)).map((f) => f.deed),
    ]);
    if (deeds.size) out.set(page.id, [...deeds]);
  }
  return (held = out);
}

/** Each page this person read, had a question of right, and then did. */
export async function handsOn(db: Db, orgId: string, userId: string): Promise<Kept[]> {
  const learned = await db.query<{ page: string; at: Date }>(
    `select a.page, min(a.at) as at from guide_answers a join guide_readers r on r.user_id = a.user_id and r.org_id = $1 and r.guide = a.guide and a.page = any(r.chapters)
      where a.user_id = $2 and a.guide = $3 and a.is_right group by 1`,
    [orgId, userId, SHIPPED_KEY],
  );
  const pairs = learned.flatMap((l) => (taughtBy().get(l.page) ?? []).map((deed) => ({ ...l, deed })));
  if (!pairs.length) return [];
  const rows = await db.query<{ page: string; at: Date }>(
    'select x.page, min(d.at) as at from unnest($2::text[], $3::timestamptz[], $4::text[]) as x(page, since, deed) join badge_deeds d on d.user_id = $1 and d.deed = x.deed and d.at > x.since group by 1',
    [userId, pairs.map((p) => p.page), pairs.map((p) => p.at), pairs.map((p) => p.deed)],
  );
  return rows.map((r) => ({ deed: 'hands-on', thing: r.page, at: r.at }));
}
