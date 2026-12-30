/**
 * A person's badges, for whoever looks (VAN-5102). Others see them only
 * once badges are on for the hub, and only after the person has seen them
 * first and kept back what they want to keep. Counts and progress are never
 * here: those are the person's alone (progress.ts, VAN-3094).
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { personalPrefs } from '../prefs/repo.ts';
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

/** The highest level each of these people was given of each badge, with how many people here share it. */
async function topsOfAll(db: Db, orgId: string, ids: readonly string[]): Promise<Map<string, Top[]>> {
  const rows = await db.query<Top & { person: string }>(
    `with mine as (select distinct on (user_id, badge) user_id, badge, round, level, need, earned_at, first_here from badge_awards where org_id = $1 and user_id = any($2::text[]) order by user_id, badge, round desc, level desc)
     select m.user_id as person, m.badge, m.round, m.level, m.need, m.earned_at as at, m.first_here as first, coalesce(h.holders, 1) as holders, coalesce(f.holders, 1) as any
       from mine m left join badge_holders h on h.org_id = $1 and h.badge = m.badge and h.round = m.round and h.level = m.level
       left join badge_holders f on f.org_id = $1 and f.badge = m.badge and f.round = 0 and f.level = 1`,
    [orgId, [...ids]],
  );
  const out = new Map<string, Top[]>();
  for (const { person, ...top } of rows) out.set(person, [...(out.get(person) ?? []), top]);
  return out;
}

/** The highest level a person was given of each badge, with how many people here share it. */
export const topsOf = async (db: Db, orgId: string, userId: string): Promise<Top[]> => (await topsOfAll(db, orgId, [userId])).get(userId) ?? [];

/** A program guide's badge, held by someone. */
const graduated = (t: Top): boolean => t.badge.startsWith(`${GRADUATE}:`);

/** The space each held program guide is in, by the guide's document. */
async function guideSpaces(db: Db, tops: readonly Top[]): Promise<Map<string, { readonly space: string; readonly name: string }>> {
  const held = [...new Set(tops.filter(graduated).map((t) => t.badge.slice(GRADUATE.length + 1)))];
  if (!held.length) return new Map();
  return new Map((await db.query<{ id: string; space: string; name: string }>('select d.id, w.id as space, w.name from documents d join workspaces w on w.id = d.workspace_id where d.id = any($1::text[])', [held])).map((r) => [r.id, r]));
}

/** The program guides' badges a person holds, each in its program's name: only a reader who may open the program's space reads which it is. */
function graduates(tops: readonly Top[], names: ReadonlyMap<string, { readonly space: string; readonly name: string }>, opens: ReadonlySet<string>): { badge: Badge; top: Top }[] {
  const base = badgeOf.get(GRADUATE);
  if (!base) return [];
  return tops.filter(graduated).map((top) => {
    const at = names.get(top.badge.slice(GRADUATE.length + 1));
    return { badge: { ...base, id: top.badge, name: at && opens.has(at.space) ? `${at.name} Graduate` : base.name }, top };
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

const founding = (g: { readonly words: string; readonly given_at: Date }): ShownBadge => ({ id: FOUNDER, name: 'Founding Member', part: 'Across everything', look: 'crest', icon: 'flag', level: 1, metal: false, stars: 0, line: g.words, does: g.words, at: g.given_at.toISOString() });

/** What each of these people holds: as `mine` for the one who reads their own, else as anyone else here sees it. `opens` is the spaces the reader may open. Nothing while badges are not on. */
export async function badgesOfAll(db: Db, orgId: string, ids: readonly string[], o: { readonly mine?: string | undefined; readonly opens: ReadonlySet<string> }): Promise<Map<string, PersonBadges> | undefined> {
  const [hub, rows, prefs, tops, founders] = await Promise.all([
    badgeHub(db, orgId),
    db.query<{ id: string; looked: boolean; picks: string[] }>('select user_id as id, looked_at is not null as looked, picks from badge_people where user_id = any($1::text[])', [[...ids]]),
    personalPrefs(db, ids, 'badges.hide'),
    topsOfAll(db, orgId, ids),
    db.query<{ id: string; words: string; given_at: Date }>('select user_id as id, words, given_at from badge_founders where org_id = $1 and user_id = any($2::text[]) and given_at is not null', [orgId, [...ids]]),
  ]);
  if (hub.state !== 'on') return undefined;
  const guides = await guideSpaces(db, [...tops.values()].flat());
  const rowOf = new Map(rows.map((r) => [r.id, r]));
  const founder = new Map(founders.map((f) => [f.id, f]));
  return new Map(
    ids.map((id) => {
      const mine = id === o.mine;
      const row = rowOf.get(id);
      const hide = prefs(id);
      return [id, !mine && (!row?.looked || hide.all) ? NOTHING : held({ people: hub.people, tops: tops.get(id) ?? [], founder: founder.get(id), picks: row?.picks ?? [], kept: new Set(mine ? [] : hide.ids), mine, guides, opens: o.opens })];
    }),
  );
}

interface Holds {
  readonly people: number;
  readonly tops: readonly Top[];
  readonly founder: { readonly words: string; readonly given_at: Date } | undefined;
  readonly picks: readonly string[];
  /** What they keep to themselves. */
  readonly kept: ReadonlySet<string>;
  readonly mine: boolean;
  readonly guides: ReadonlyMap<string, { readonly space: string; readonly name: string }>;
  readonly opens: ReadonlySet<string>;
}

/** One person's badges in the order they show, less what they keep to themselves. */
function held(h: Holds): PersonBadges {
  const won = [...h.tops.flatMap((top) => (badgeOf.has(top.badge) ? [{ badge: badgeOf.get(top.badge)!, top }] : [])), ...graduates(h.tops, h.guides, h.opens)].filter((x) => !h.kept.has(x.badge.id)).sort(byStanding(h.people));
  const first = h.founder && !h.kept.has(FOUNDER) ? [founding(h.founder)] : [];
  const shown = won.map(({ badge, top }) => shownBadge(badge, top, h.people, isRare(top.holders, h.people), h.mine ? wonWords(badge, top.need) : asksWords(badge, top.need)));
  const picks = h.picks.flatMap((id) => shown.filter((s) => s.id === id)).slice(0, PICKS);
  const mark = new Set(picks.map((p) => p.id));
  const firsts = h.tops.flatMap((t) => (firstOf.has(t.badge) && !h.kept.has(t.badge) ? [{ f: firstOf.get(t.badge)!, t }] : [])).sort((a, b) => FIRSTS.indexOf(a.f) - FIRSTS.indexOf(b.f));
  return { badges: [...first, ...picks, ...shown.filter((s) => !mark.has(s.id))], picked: picks.length, firsts: firsts.map(({ f }) => ({ ...pinOf(f, true), does: h.mine ? wonFirst(f) : f.does })), total: first.length + shown.length + firsts.length };
}

/** What a person holds, as `mine` for themselves, else as anyone else here sees it. */
export const badgesOf = async (db: Db, orgId: string, userId: string, o: { readonly mine: boolean; readonly opens: ReadonlySet<string> }): Promise<PersonBadges | undefined> =>
  (await badgesOfAll(db, orgId, [userId], { opens: o.opens, ...(o.mine ? { mine: userId } : {}) }))?.get(userId);

/** What a first's holder reads, by its id. */
export const firstWords = (id: string): string | undefined => {
  const f = firstOf.get(id);
  return f && wonFirst(f);
};
