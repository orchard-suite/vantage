/**
 * What a person has not been told yet about their badges (VAN-5101): what
 * they earned, what they were given, and good news about one they hold.
 * Each line says why. Told once, on whichever device showed it first; it
 * never sends a mail, never fills the Inbox, and never makes a sound.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import type { Db } from '../db/db.ts';
import { readPrefs } from '../prefs/repo.ts';
import type { Prefs } from '../prefs/model.ts';
import { progress, tallyOf } from './judge.ts';
import { roundOf, isMetal } from './ladder.ts';
import type { PrestigeOffer } from './progress.ts';
import { badgeHub, badgeOf, firstOf, isRare, type Hub } from './read.ts';
import { byStanding, FOUNDER, levelWords, METALS, pinOf, shareWords, shownBadge, type BadgeArt, type ShownBadge, type Top } from './shown.ts';
import { thingsNamed } from './things.ts';
import { wonFirst, wonWords } from './words.ts';

/** A badge earned this long before the page asked was earned while its person was away. */
const AWAY = "interval '30 minutes'";
/** Lines the corner card holds; the rest are "and N more". */
export const ON_NEWS = 4;
/** Badges a person's own page shows big after they come back. */
const BIG = 12;

export interface NewsLine {
  readonly art: BadgeArt;
  readonly mark?: ShownBadge['mark'];
  readonly rare?: true;
  /** "Silver", "Prestige 1, bronze"; nothing for one earned once. */
  readonly word: string;
  readonly why: string;
  /** What did it, when the reader may open it. */
  readonly thing?: { readonly title: string; readonly href: string };
  /** "2 of 5 people here", and "Next is gold, at 100". */
  readonly share?: string;
  readonly next?: string;
  readonly prestige?: PrestigeOffer;
  /** It may stand first on their page. */
  readonly picks: boolean;
}

/** Good news about a badge they hold. */
export interface AboutLine {
  readonly art: BadgeArt;
  readonly title: string;
  readonly says: string;
}

export interface BadgeNews {
  readonly show: Prefs['badges.show'];
  /** How many badges and firsts are new. */
  readonly count: number;
  /** They came while the person was elsewhere. */
  readonly away: boolean;
  readonly lines: readonly NewsLine[];
  readonly about: readonly AboutLine[];
  /** Badges new to the list since their last look. */
  readonly added: number;
  /** Something is theirs that their own page has not shown them yet, told or not. */
  readonly unseen: boolean;
  /** The moment these were read: telling the hub they were shown names it, so one earned since is not lost. */
  readonly upTo: string;
}

interface Fresh extends Top {
  /** How many of the levels below it came with it. */
  readonly given: Date;
}

/** The levels a person was given and `where` picks, the highest of each badge. */
const freshOf = (db: Db, orgId: string, userId: string, where: string, since?: Date | null): Promise<Fresh[]> =>
  db.query<Fresh>(
    `select x.badge, x.round, x.level, x.need, x.earned_at as at, x.given_at as given, x.first_here as first, coalesce(h.holders, 1) as holders, coalesce(f.holders, 1) as any
       from (select distinct on (a.badge) a.* from badge_awards a where a.org_id = $1 and a.user_id = $2 and ${where} ${since === undefined ? '' : 'and a.given_at > $3'} order by a.badge, a.round desc, a.level desc) x
       left join badge_holders h on h.org_id = $1 and h.badge = x.badge and h.round = x.round and h.level = x.level
       left join badge_holders f on f.org_id = $1 and f.badge = x.badge and f.round = 0 and f.level = 1`,
    since === undefined ? [orgId, userId] : [orgId, userId, since],
  );

/** The thing whose deed reached each count, for a badge that counts different things. */
async function reachedBy(ctx: AppContext, p: Principal, fresh: readonly Fresh[]): Promise<Map<string, { title: string; href: string }>> {
  const asked = fresh.flatMap((f) => {
    const m = f.badge.startsWith('program-graduate:') ? undefined : (badgeOf.get(f.badge)?.measure ?? (firstOf.has(f.badge) ? { count: firstOf.get(f.badge)!.deed } : undefined));
    const deed = m && ('count' in m && !m.thing ? m.count : 'first' in m && f.need === 1 ? m.first : undefined);
    return deed ? [{ badge: f.badge, deed, nth: f.need }] : [];
  });
  if (!asked.length) return new Map();
  const rows = await ctx.db.query<{ badge: string; thing: string }>(
    'select x.badge, t.thing from unnest($2::text[], $3::text[], $4::int[]) as x(badge, deed, nth) cross join lateral (select d.thing from badge_deeds d where d.user_id = $1 and d.deed = x.deed group by d.thing order by min(d.at) offset x.nth - 1 limit 1) t',
    [p.userId, asked.map((a) => a.badge), asked.map((a) => a.deed), asked.map((a) => a.nth)],
  );
  const named = await thingsNamed(ctx, p, rows.map((r) => r.thing));
  return new Map(rows.flatMap((r) => (named.has(r.thing) ? [[r.badge, { title: named.get(r.thing)!.title, href: named.get(r.thing)!.href }] as const] : [])));
}

async function linesOf(ctx: AppContext, p: Principal, hub: Hub, all: readonly Fresh[], most: number): Promise<NewsLine[]> {
  const badges = all.flatMap((top) => {
    const badge = badgeOf.get(top.badge.split(':')[0]!);
    return badge ? [{ badge: { ...badge, id: top.badge }, top }] : [];
  });
  const firsts = all.filter((f) => firstOf.has(f.badge)).sort((a, b) => b.at.getTime() - a.at.getTime());
  const shown = [...badges.sort(byStanding(hub.people)).map((b) => b.top), ...firsts].slice(0, most);
  const why = await reachedBy(ctx, p, shown as readonly Fresh[]);
  // One that prestige was pressed on is past this offer.
  const golds = badges.filter(({ badge, top }) => badge.climb && top.level === 3).map((b) => b.top);
  const pressed = new Set(golds.length ? (await ctx.db.query<{ at: string }>("select badge || ' ' || round as at from badge_presses where user_id = $1", [p.userId])).map((r) => r.at) : []);
  const tally = golds.length ? await tallyOf(ctx.db, p.userId) : undefined;
  return shown.map((top): NewsLine => {
    const thing = why.get(top.badge);
    const first = firstOf.get(top.badge);
    if (first) return { art: pinOf(first, true), word: '', why: wonFirst(first), ...(thing ? { thing } : {}), picks: false };
    const badge = badges.find((b) => b.top === top)!.badge;
    const s = shownBadge(badge, top, hub.people, isRare(top.holders, hub.people), '');
    const needs = roundOf(badge, top.round);
    const next = needs[top.level];
    const offer = tally && badge.climb && top.level === 3 && !pressed.has(`${badge.id} ${top.round + 1}`) ? { round: top.round + 1, count: progress(badge, tally, new Map(), new Date()).count, gold: top.need, next: roundOf(badge, top.round + 1)[2]! } : undefined;
    return {
      art: s,
      ...(s.mark ? { mark: s.mark } : {}),
      ...(s.rare ? { rare: true as const } : {}),
      word: levelWords(badge, top.round, top.level),
      why: wonWords(badge, top.need),
      ...(thing ? { thing } : {}),
      ...(hub.people > 1 ? { share: `${s.rare ? 'Rare. ' : ''}${shareWords(top.holders, hub.people)} ${top.holders === 1 && hub.people < 100 ? 'has' : 'have'} ${isMetal(badge) && !top.round ? METALS[top.level]!.toLowerCase() : 'this'}.` } : {}),
      ...(isMetal(badge) && next !== undefined ? { next: `Next is ${METALS[top.level + 1]!.toLowerCase()}, at ${next.toLocaleString('en-US')}.` } : {}),
      ...(offer ? { prestige: offer } : {}),
      picks: true,
    };
  });
}

/** What a person was not told yet; undefined while badges are not on here. */
export async function badgeNews(ctx: AppContext, p: Principal): Promise<BadgeNews | undefined> {
  const hub = await badgeHub(ctx.db, p.orgId);
  if (hub.state !== 'on') return undefined;
  const now = new Date();
  const [prefs, fresh, news, founder, added, away, unseen] = await Promise.all([
    readPrefs(ctx.db, p.userId),
    freshOf(ctx.db, p.orgId, p.userId, 'a.told_at is null'),
    ctx.db.query<{ badge: string; kind: 'rare' | 'followed' }>('select badge, kind from badge_news where user_id = $1 and told_at is null order by at', [p.userId]),
    maybe<{ words: string }>(ctx.db, 'select words from badge_founders where org_id = $1 and user_id = $2 and given_at is not null and told_at is null', [p.orgId, p.userId]),
    maybe<{ n: number }>(ctx.db, 'select count(*)::int as n from badge_list l join badge_people b on b.user_id = $1 and l.at > greatest(b.seen_at, b.list_told_at)', [p.userId]),
    maybe<{ away: boolean }>(ctx.db, `select coalesce(min(given_at) < now() - ${AWAY}, false) as away from badge_awards where org_id = $1 and user_id = $2 and told_at is null`, [p.orgId, p.userId]),
    maybe(ctx.db, `select 1 from badge_people b where b.user_id = $1 and (exists (select 1 from badge_awards a where a.user_id = $1 and a.given_at > coalesce(b.seen_at, '-infinity')) or exists (select 1 from badge_founders f where f.user_id = $1 and f.given_at > coalesce(b.seen_at, '-infinity')))`, [p.userId]),
  ]);
  const given: NewsLine[] = founder ? [{ art: { id: FOUNDER, name: 'Founding Member', part: 'Across everything', look: 'crest', icon: 'flag', level: 1, metal: false, stars: 0 }, word: 'Given to you', why: founder.words, picks: false }] : [];
  const lines = await linesOf(ctx, p, hub, fresh, ON_NEWS - given.length);
  const tops = news.length ? new Map((await freshOf(ctx.db, p.orgId, p.userId, 'true')).map((t) => [t.badge, t])) : new Map<string, Fresh>();
  const about = news.flatMap((n): AboutLine[] => {
    const badge = badgeOf.get(n.badge);
    const top = tops.get(n.badge);
    if (!badge || !top) return [];
    const { line: _line, does: _does, ...art } = shownBadge(badge, top, hub.people, isRare(top.holders, hub.people), '');
    return n.kind === 'rare'
      ? [{ art, title: `${badge.name} is now rare`, says: `${shareWords(top.any, hub.people)} ${top.any === 1 ? 'has' : 'have'} it. It moved up on your page.` }]
      : [{ art, title: `Somebody followed you in ${badge.name}`, says: 'You were the only one. Now you are First here, for good.' }];
  });
  return { show: prefs['badges.show'], count: fresh.length + given.length, away: away?.away ?? false, lines: [...given, ...lines], about, added: added?.n ?? 0, unseen: unseen !== undefined, upTo: now.toISOString() };
}

/** What is new on a person's own page since they last looked, big; nothing at their very first look, when all of it is. */
export async function newSince(ctx: AppContext, p: Principal): Promise<{ readonly since: string; readonly lines: readonly NewsLine[] } | undefined> {
  const seen = (await maybe<{ seen_at: Date | null }>(ctx.db, 'select seen_at from badge_people where user_id = $1', [p.userId]))?.seen_at;
  if (!seen) return undefined;
  const hub = await badgeHub(ctx.db, p.orgId);
  const lines = await linesOf(ctx, p, hub, await freshOf(ctx.db, p.orgId, p.userId, 'true', seen), BIG);
  return lines.length ? { since: seen.toISOString(), lines } : undefined;
}

/** Notes that a page showed a person what was new, up to the moment it was read. */
export async function noteTold(db: Db, userId: string, upTo: Date): Promise<void> {
  await db.query('update badge_awards set told_at = now() where user_id = $1 and told_at is null and given_at <= $2', [userId, upTo]);
  await db.query('update badge_news set told_at = now() where user_id = $1 and told_at is null and at <= $2', [userId, upTo]);
  await db.query('update badge_founders set told_at = now() where user_id = $1 and told_at is null and given_at <= $2', [userId, upTo]);
  await db.query('update badge_people set list_told_at = $2 where user_id = $1', [userId, upTo]);
}

/** Notes that a person looked at their own badges: what is new to them starts again here, and from their first look others see them too. */
export async function noteLooked(db: Db, userId: string, upTo: Date): Promise<void> {
  await db.query("update badge_people set looked_at = coalesce(looked_at, now()), seen_at = $2 where user_id = $1", [userId, upTo]);
  await noteTold(db, userId, upTo);
}
