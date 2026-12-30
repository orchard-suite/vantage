/**
 * A person's badges, for whoever looks (VAN-5102). Others see them only
 * once badges are on for the hub, and only after the person has seen them
 * first and kept back what they want to keep. Counts and progress are never
 * here: those are the person's alone (progress.ts, VAN-3094).
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { readPrefs } from '../prefs/repo.ts';
import { BADGES, type Badge } from './catalog.ts';
import { FIRSTS } from './firsts.ts';
import { RARE, RARE_FROM } from './settle.ts';
import { byStanding, FOUNDER, pinOf, shownBadge, type ShownBadge, type ToldBadge, type Top } from './shown.ts';
import { asksWords, wonFirst, wonWords } from './words.ts';

export type BadgeState = 'off' | 'practice' | 'opening' | 'on';
/** How many a person picks to stand first, and how many the card over their face shows. */
export const PICKS = 6;
export const ON_CARD = 3;

export const badgeOf = new Map(BADGES.map((b) => [b.id, b]));
export const firstOf = new Map(FIRSTS.map((f) => [f.id, f]));
const GRADUATE = 'program-graduate';

export interface Hub {
  readonly state: BadgeState;
  readonly people: number;
  readonly openedAt: Date | null;
}
export async function badgeHub(db: Db, orgId: string): Promise<Hub> {
  const r = await maybe<{ state: BadgeState; people: number; opened_at: Date | null }>(db, 'select state, people, opened_at from badge_orgs where org_id = $1', [orgId]);
  return { state: r?.state ?? 'off', people: r?.people ?? 0, openedAt: r?.opened_at ?? null };
}

export const isRare = (holders: number, people: number): boolean => people >= RARE_FROM && holders / people < RARE;

/** The highest level a person was given of each badge, with how many people here share it. */
export async function topsOf(db: Db, orgId: string, userId: string): Promise<Top[]> {
  return db.query<Top>(
    `with mine as (select distinct on (badge) badge, round, level, need, earned_at, first_here from badge_awards where org_id = $1 and user_id = $2 order by badge, round desc, level desc)
     select m.badge, m.round, m.level, m.need, m.earned_at as at, m.first_here as first, coalesce(h.holders, 1) as holders, coalesce(f.holders, 1) as any
       from mine m left join badge_holders h on h.org_id = $1 and h.badge = m.badge and h.round = m.round and h.level = m.level
       left join badge_holders f on f.org_id = $1 and f.badge = m.badge and f.round = 0 and f.level = 1`,
    [orgId, userId],
  );
}

/** The program guides' badges a person holds, each in its program's name: only a reader who may open the program's space reads which it is. */
async function graduates(db: Db, tops: readonly Top[], opens: ReadonlySet<string>): Promise<{ badge: Badge; top: Top }[]> {
  const base = badgeOf.get(GRADUATE);
  const held = tops.filter((t) => t.badge.startsWith(`${GRADUATE}:`));
  if (!base || !held.length) return [];
  const names = new Map(
    (await db.query<{ id: string; space: string; name: string }>('select d.id, w.id as space, w.name from documents d join workspaces w on w.id = d.workspace_id where d.id = any($1::text[])', [held.map((t) => t.badge.slice(GRADUATE.length + 1))])).map((r) => [r.id, r]),
  );
  return held.flatMap((top) => {
    const at = names.get(top.badge.slice(GRADUATE.length + 1));
    return [{ badge: { ...base, id: top.badge, name: at && opens.has(at.space) ? `${at.name} Graduate` : base.name }, top }];
  });
}

export interface PersonBadges {
  /** Founding Member first, then what they picked, then what stands out most. */
  readonly badges: readonly ShownBadge[];
  /** How many of the first ones they picked themselves; the rest of the showcase fills by the order. */
  readonly picked: number;
  readonly firsts: readonly ToldBadge[];
  /** Badges and firsts together. */
  readonly total: number;
}

const NOTHING: PersonBadges = { badges: [], picked: 0, firsts: [], total: 0 };

/** The founding badge, once given. */
async function founding(db: Db, orgId: string, userId: string): Promise<ShownBadge[]> {
  const g = await maybe<{ words: string; given_at: Date }>(db, 'select words, given_at from badge_founders where org_id = $1 and user_id = $2 and given_at is not null', [orgId, userId]);
  return g ? [{ id: FOUNDER, name: 'Founding Member', part: 'Across everything', look: 'crest', icon: 'flag', level: 1, metal: false, stars: 0, line: g.words, does: g.words, at: g.given_at.toISOString() }] : [];
}

/** What a person holds, as `mine` for themselves, else as anyone else here sees it. `opens` is the spaces the reader may open. */
export async function badgesOf(db: Db, orgId: string, userId: string, o: { readonly mine: boolean; readonly opens: ReadonlySet<string> }): Promise<PersonBadges | undefined> {
  const [hub, row, prefs, tops, founder] = await Promise.all([
    badgeHub(db, orgId),
    maybe<{ looked: boolean; picks: string[] }>(db, 'select looked_at is not null as looked, picks from badge_people where user_id = $1', [userId]),
    readPrefs(db, userId),
    topsOf(db, orgId, userId),
    founding(db, orgId, userId),
  ]);
  if (hub.state !== 'on') return undefined;
  const hide = prefs['badges.hide'];
  if (!o.mine && (!row?.looked || hide.all)) return NOTHING;
  const kept = new Set(o.mine ? [] : hide.ids);
  const held = [...tops.flatMap((top) => (badgeOf.has(top.badge) ? [{ badge: badgeOf.get(top.badge)!, top }] : [])), ...(await graduates(db, tops, o.opens))].filter((h) => !kept.has(h.badge.id)).sort(byStanding(hub.people));
  const first = founder.filter((f) => !kept.has(f.id));
  const shown = held.map(({ badge, top }) => shownBadge(badge, top, hub.people, isRare(top.holders, hub.people), o.mine ? wonWords(badge, top.need) : asksWords(badge, top.need)));
  const picks = (row?.picks ?? []).flatMap((id) => shown.filter((s) => s.id === id)).slice(0, PICKS);
  const mark = new Set(picks.map((p) => p.id));
  const firsts = tops.flatMap((t) => (firstOf.has(t.badge) && !kept.has(t.badge) ? [{ f: firstOf.get(t.badge)!, t }] : [])).sort((a, b) => FIRSTS.indexOf(a.f) - FIRSTS.indexOf(b.f));
  return { badges: [...first, ...picks, ...shown.filter((s) => !mark.has(s.id))], picked: picks.length, firsts: firsts.map(({ f }) => ({ ...pinOf(f, true), does: o.mine ? wonFirst(f) : f.does })), total: first.length + shown.length + firsts.length };
}

/** What a first's holder reads, by its id. */
export const firstWords = (id: string): string | undefined => {
  const f = firstOf.get(id);
  return f && wonFirst(f);
};
