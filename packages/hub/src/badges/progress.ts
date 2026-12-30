/**
 * How far one person is on every badge (VAN-5102): what the All badges page
 * and the private half of their own page show. It is worked out for the
 * person themselves and for no one else, not their manager and not an admin
 * (VAN-3094), so nothing here takes a reader.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { headingSlug, pagesOf } from '@vantage/model';
import { guideHref, type GuideBook } from '../guide/book.ts';
import { quizzesOf, type QuizEnd } from '../guide/quiz.ts';
import { shippedCovered } from '../guide/coverage.ts';
import { shippedGuide, SHIPPED_KEY } from '../guide/shipped.ts';
import { can } from '../roles.ts';
import { chatsOn, sproutSettings } from '../sprout/settings.ts';
import { ACROSS, BADGES, PARTS, type Badge, type Part } from './catalog.ts';
import { CHIEF_ASKS, FIRSTS, needsOf, SET_PAGES, SETS, type First, type FirstSet, type Need, type Start } from './firsts.ts';
import { awardsOf, progress, tallyOf, type Award, type Tally } from './judge.ts';
import { isMetal, levelsOf, roundOf } from './ladder.ts';
import { deedsOf, steps } from './records.ts';
import { badgeHub, isRare } from './read.ts';
import { artOf, METALS, pinOf, type BadgeArt, type ToldBadge } from './shown.ts';
import { doesOf } from './words.ts';

/** What a badge asks of whoever holds its gold, before they press prestige. */
export interface PrestigeOffer {
  /** The round it opens. */
  readonly round: number;
  readonly count: number;
  readonly gold: number;
  /** The gold it would then climb to. */
  readonly next: number;
}

export interface BadgeRow {
  readonly art: BadgeArt;
  readonly does: string;
  readonly mark?: 'first' | 'only';
  readonly rare?: true;
  /** Each level of the round they are in: what it asks for, and whether they hold it. */
  readonly levels: readonly { readonly need: number; readonly got: boolean }[];
  /** How far to the next level: "20 of 100", and what it leads to. */
  readonly next?: { readonly count: number; readonly need: number; readonly to: string };
  readonly prestige?: PrestigeOffer;
  /** Where to begin, on one not started. */
  readonly start?: Start;
  /** How many people here hold it. */
  readonly holders: number;
  /** Nobody here holds it yet, so the first is still open. */
  readonly open?: true;
  readonly fresh?: true;
  readonly surprise?: true;
}

export interface FirstRow {
  readonly art: BadgeArt;
  readonly does: string;
  readonly start: Start;
  readonly fresh?: true;
}
export interface FirstsOf {
  readonly set: FirstSet;
  readonly got: number;
  readonly firsts: readonly FirstRow[];
}

export interface AllBadges {
  readonly held: number;
  readonly of: number;
  /** Levels of everyone's first round, held and there. */
  readonly levels: { readonly held: number; readonly of: number };
  readonly people: number;
  /** They hold Founding Member, which is given and so is in no count here. */
  readonly founder: boolean;
  readonly parts: readonly { readonly part: Part; readonly got: number; readonly rows: readonly BadgeRow[] }[];
  readonly firsts: readonly FirstsOf[];
  /** Up to three open firsts, each of another set, the least done first. */
  readonly tryNext: readonly FirstRow[];
}

/** What the private half of a person's own page shows. */
export interface OwnPart {
  readonly closest: readonly { readonly art: BadgeArt; readonly does: string; readonly next: NonNullable<BadgeRow['next']> }[];
  readonly year: YearNumbers;
  readonly tried: { readonly done: number; readonly of: number; readonly parts: readonly { readonly part: Part; readonly dots: readonly { readonly title: string; readonly href: string; readonly done: boolean }[] }[] };
}
export interface YearNumbers {
  readonly year: number;
  readonly finished: number;
  /** Of what was finished, how much an agent of theirs worked. */
  readonly byAgents: number;
  readonly pages: number;
  readonly pagesByAgents: number;
  readonly decisions: number;
  readonly runs: number;
  /** The most agents at work at one time. */
  readonly atOnce: number;
  readonly read: number;
  readonly readOf: number;
}

const FEW_CLOSEST = 3;
const TRY_NEXT = 3;
const HOW = 'How to start';

/** Everything one person's progress is worked out from. */
interface Mine {
  readonly tally: Tally;
  readonly awards: readonly Award[];
  readonly people: number;
  readonly firstHere: ReadonlySet<string>;
  readonly holders: ReadonlyMap<string, number>;
  /** Guide pages read, and the pages a question of was right. */
  readonly read: ReadonlySet<string>;
  readonly right: ReadonlySet<string>;
  readonly fresh: ReadonlySet<string>;
  readonly has: ReadonlySet<Need>;
  readonly now: Date;
}

type Who = Pick<Principal, 'orgId' | 'userId' | 'system' | 'viewAs'>;

/** What this person has of what a first may need. */
async function haves(db: Db, p: Who): Promise<Set<Need>> {
  const [sprout, user] = await Promise.all([sproutSettings(db, p.orgId), maybe<{ office: boolean }>(db, "select 'microsoft' = any(day_reached) as office from users where id = $1", [p.userId])]);
  return new Set<Need>([...(chatsOn(sprout) ? (['sprout'] as const) : []), ...(user?.office ? (['office'] as const) : []), ...(can(p, 'people', 'act') ? (['admin'] as const) : [])]);
}
/** Whether a first is shown to a person: one they hold, or one they can earn. */
const shows = (f: First, held: ReadonlySet<string>, has: ReadonlySet<Need>): boolean => held.has(f.id) || needsOf(f).every((n) => has.has(n));

const at = (badge: string, round: number, level: number): string => `${badge}\n${round}\n${level}`;

async function mineOf(db: Db, p: Who): Promise<Mine> {
  const { orgId, userId } = p;
  const [tally, awards, hub, marks, holders, reader, right, fresh, has] = await Promise.all([
    tallyOf(db, userId),
    awardsOf(db, userId),
    badgeHub(db, orgId),
    db.query<{ badge: string; round: number; level: number }>('select badge, round, level from badge_awards where user_id = $1 and first_here', [userId]),
    db.query<{ badge: string; round: number; level: number; holders: number }>('select badge, round, level, holders from badge_holders where org_id = $1', [orgId]),
    maybe<{ chapters: string[] }>(db, 'select chapters from guide_readers where org_id = $1 and user_id = $2 and guide = $3', [orgId, userId, SHIPPED_KEY]),
    db.query<{ page: string }>('select distinct page from guide_answers where user_id = $1 and guide = $2 and is_right', [userId, SHIPPED_KEY]),
    // New to the list since their last look; to someone who never looked, none is newer than another.
    db.query<{ badge: string }>('select l.badge from badge_list l join badge_people b on b.user_id = $1 and l.at > b.seen_at', [userId]),
    haves(db, p),
  ]);
  return {
    tally,
    awards,
    people: hub.people,
    firstHere: new Set(marks.map((m) => at(m.badge, m.round, m.level))),
    holders: new Map(holders.map((h) => [at(h.badge, h.round, h.level), h.holders])),
    read: new Set(reader?.chapters ?? []),
    right: new Set(right.map((r) => r.page)),
    fresh: new Set(fresh.map((f) => f.badge)),
    has,
    now: new Date(),
  };
}


const page = (id: string): string => guideHref(shippedGuide(), id);

/** Where to begin on a badge: its own thing to do, else the page of the guide that teaches it. */
function startOf(b: Badge): Start | undefined {
  const book = shippedGuide();
  const m = b.measure;
  if ('firsts' in m) return { at: '#firsts', says: HOW };
  if ('count' in m && m.count === 'part-done') {
    const first = book.guide.parts.find((x) => x.name === m.thing)?.pages[0];
    return first ? { at: page(first), says: HOW } : undefined;
  }
  if ('count' in m && m.count === 'path-done' && m.thing) return { at: `${book.href}?path=${m.thing}`, says: HOW };
  if ('count' in m && m.count === 'word') return { at: `${book.href}?quiz=words`, says: HOW };
  if ('about' in m || 'held' in m) return undefined;
  const taught = [...book.pages.values()].find((x) => b.features?.some((f) => x.features.includes(f)));
  const part = book.guide.parts.find((x) => x.name === b.part);
  const home = taught?.id ?? part?.pages[0];
  return home ? { at: page(home), says: HOW } : undefined;
}

/** For one earned once: how many of the parts it asks for are done. */
function onceNext(b: Badge, m: Mine): BadgeRow['next'] {
  const x = b.measure;
  if ('count' in x && (x.count === 'part-done' || x.count === 'path-done')) {
    const { guide } = shippedGuide();
    const pages = x.count === 'part-done' ? guide.parts.find((p) => p.name === x.thing)?.pages : guideRouteOf(x.thing);
    if (!pages?.length) return undefined;
    const done = x.count === 'part-done' ? m.read : m.right;
    return { count: pages.filter((p) => done.has(p)).length, need: pages.length, to: x.count === 'part-done' ? 'pages read' : 'pages, each with a question right' };
  }
  if ('holds' in x) {
    const has = new Set((m.tally.deeds.get(x.holds) ?? []).map((d) => d.thing));
    return { count: x.things.filter((t) => has.has(t)).length, need: x.things.length, to: 'done' };
  }
  if ('held' in x) {
    const holds = new Set(m.awards.map((a) => at(a.badge, a.round, a.level)));
    const golds = x.gold ? Math.min(x.gold.need, BADGES.filter((o) => o.id !== b.id && isMetal(o) && (x.gold!.of ? x.gold!.of.includes(o.id) : o.part === x.gold!.part) && holds.has(at(o.id, 0, 3))).length) : 0;
    const some = x.any ? Math.min(x.any.need, x.any.of.filter((id) => holds.has(at(id, 0, 1))).length) : 0;
    return { count: x.held.filter((id) => holds.has(at(id, 0, 1))).length + golds + some, need: x.held.length + (x.gold?.need ?? 0) + (x.any?.need ?? 0), to: 'badges' };
  }
  return undefined;
}

const guideRouteOf = (path: string | undefined): readonly string[] | undefined => {
  const { guide } = shippedGuide();
  const r = guide.paths?.find((p) => p.id === path);
  return r?.parts ? pagesOf({ ...guide, parts: r.parts }) : undefined;
};

function rowOf(b: Badge, m: Mine): BadgeRow {
  const mine = m.awards.filter((a) => a.badge === b.id);
  const pressed = Math.max(0, ...m.tally.presses.filter((p) => p.badge === b.id).map((p) => p.round));
  const level = Math.max(0, ...mine.filter((a) => a.round === pressed).map((a) => a.level));
  const needs = roundOf(b, pressed);
  const count = progress(b, m.tally, new Map(m.awards.map((a) => [at(a.badge, a.round, a.level), a])), m.now).count;
  const here = m.holders.get(at(b.id, 0, 1)) ?? 0;
  const top = m.holders.get(at(b.id, pressed, level)) ?? 0;
  const held = mine.length > 0;
  const mark = !held || m.people < 2 ? undefined : here <= 1 ? 'only' : top <= 1 || m.firstHere.has(at(b.id, pressed, level)) ? 'first' : undefined;
  // A surprise says that it is there, and nothing of what it is.
  if (b.surprise && !held) return { art: { ...artOf(b, 0, 0), id: `surprise:${headingSlug(b.part)}:${BADGES.filter((x) => x.surprise).indexOf(b)}`, name: 'A surprise', icon: 'help' }, does: 'It shows itself once you earn it.', levels: [], holders: here, surprise: true };
  const need = needs[level];
  const next = isMetal(b) ? (need === undefined ? undefined : { count: Math.min(count, need), need, to: `to ${METALS[level + 1]!.toLowerCase()}` }) : held ? undefined : onceNext(b, m);
  const offer = b.climb && level === 3 ? { round: pressed + 1, count, gold: needs[2]!, next: roundOf(b, pressed + 1)[2]! } : undefined;
  const start = held ? undefined : startOf(b);
  return {
    art: artOf(b, level, pressed),
    does: doesOf(b),
    ...(mark ? { mark } : {}),
    ...(held && isRare(top, m.people) ? { rare: true as const } : {}),
    // One earned once has one level, which needs no number.
    levels: isMetal(b) ? needs.map((n, i) => ({ need: n, got: i < level })) : [],
    ...(next ? { next } : {}),
    ...(offer ? { prestige: offer } : {}),
    ...(start ? { start } : {}),
    holders: here,
    ...(here ? {} : { open: true as const }),
    ...(m.fresh.has(b.id) ? { fresh: true as const } : {}),
  };
}

/** One badge as its person stands on it. */
export const openRow = async (db: Db, p: Who, badge: Badge): Promise<BadgeRow> => rowOf(badge, await mineOf(db, p));

const firstRow = (f: First, held: ReadonlySet<string>, m: Mine): FirstRow => ({ art: pinOf(f, held.has(f.id)), does: f.does, start: f.start, ...(m.fresh.has(f.id) ? { fresh: true as const } : {}) });

/** The sets a person can earn, with what they hold of each. */
function setsOf(m: Mine): FirstsOf[] {
  const held = new Set(m.awards.map((a) => a.badge));
  return SETS.flatMap((set) => {
    const firsts = FIRSTS.filter((f) => f.set === set && shows(f, held, m.has)).map((f) => firstRow(f, held, m));
    return firsts.length ? [{ set, got: firsts.filter((f) => f.art.level).length, firsts }] : [];
  });
}

/** An open first from each of up to three sets, the set least done first. */
const nextOf = (sets: readonly FirstsOf[]): FirstRow[] =>
  sets
    .filter((s) => s.got < s.firsts.length)
    .sort((a, b) => a.got / a.firsts.length - b.got / b.firsts.length)
    .slice(0, TRY_NEXT)
    .map((s) => s.firsts.find((f) => !f.art.level)!);

export async function allBadges(db: Db, p: Principal): Promise<AllBadges | undefined> {
  if ((await badgeHub(db, p.orgId)).state !== 'on') return undefined;
  const [m, given] = await Promise.all([mineOf(db, p), maybe(db, 'select 1 from badge_founders where user_id = $1 and given_at is not null', [p.userId])]);
  const listed = BADGES.filter((b) => b.id !== 'program-graduate' && (!b.retired || m.awards.some((a) => a.badge === b.id)));
  const parts = [...PARTS, ACROSS].map((part) => {
    const rows = listed.filter((b) => b.part === part).map((b) => rowOf(b, m));
    return { part: part as Part, got: rows.filter((r) => r.art.level || r.art.stars).length, rows };
  });
  const firsts = setsOf(m);
  const first = new Set(m.awards.filter((a) => a.round === 0).map((a) => at(a.badge, 0, a.level)));
  const gotFirsts = firsts.reduce((n, s) => n + s.got, 0);
  const allFirsts = firsts.reduce((n, s) => n + s.firsts.length, 0);
  return {
    held: parts.reduce((n, x) => n + x.got, 0) + gotFirsts,
    of: listed.length + allFirsts,
    levels: { held: listed.reduce((n, b) => n + Array.from({ length: levelsOf(b) }, (_, i) => first.has(at(b.id, 0, i + 1))).filter(Boolean).length, 0) + gotFirsts, of: listed.reduce((n, b) => n + levelsOf(b), 0) + allFirsts },
    people: m.people,
    founder: given !== undefined,
    parts,
    firsts,
    tryNext: nextOf(firsts),
  };
}

/** The features a person can be seen to use: each with a deed behind it, by the part of the guide that teaches it. */
function triedOf(m: Mine): OwnPart['tried'] {
  const book = shippedGuide();
  const done = (deeds: readonly string[]): boolean => deeds.some((d) => m.tally.deeds.has(d));
  const dots = shippedCovered().flatMap((f) => {
    const deeds = [...BADGES.filter((b) => b.shape !== 'seal' && b.features?.includes(f.id)).flatMap((b) => deedsOf(b.measure)), ...FIRSTS.filter((x) => x.features?.includes(f.id)).map((x) => x.deed)];
    const at = book.guide.parts.flatMap((x) => x.pages.map((id) => ({ part: x.name, id }))).find((x) => book.pages.get(x.id)?.features.includes(f.id));
    return deeds.length && at ? [{ part: at.part, title: f.title, href: page(at.id), done: done(deeds) }] : [];
  });
  return { done: dots.filter((d) => d.done).length, of: dots.length, parts: PARTS.map((part) => ({ part, dots: dots.filter((d) => d.part === part).map(({ part: _, ...d }) => d) })).filter((x) => x.dots.length) };
}

async function yearOf(db: Db, userId: string, m: Mine): Promise<YearNumbers> {
  const year = m.now.getFullYear();
  // Work of theirs that finished with proof, and how much of it an agent had taken on.
  const done = (await db.query<{ n: number; agents: number }>("select count(distinct thing)::int as n, (count(distinct thing) filter (where deed = 'shift'))::int as agents from badge_deeds where user_id = $1 and deed in ('proven', 'shift') and coalesce(until, at) >= make_date($2, 1, 1)", [userId, year]))[0]!;
  const wrote = (await db.query<{ n: number }>("select count(*)::int as n from badge_deeds p join lateral (select v.surface from versions v where v.document_id = p.thing order by v.created_at limit 1) f on f.surface <> 'browser' where p.user_id = $1 and p.deed = 'page' and p.day >= make_date($2, 1, 1)", [userId, year]))[0]!;
  const things = (deed: string): Set<string> => new Set((m.tally.deeds.get(deed) ?? []).filter((d) => d.day.startsWith(String(year))).map((d) => d.thing));
  const flights = (m.tally.deeds.get('flight') ?? []).filter((d) => d.day.startsWith(String(year)));
  return { year, finished: done.n, byAgents: done.agents, pages: things('page').size, pagesByAgents: wrote.n, decisions: things('decided').size, runs: things('flight').size, atOnce: steps('air', flights, m.now).at(-1)?.value ?? 0, read: pagesOf(shippedGuide().guide).filter((x) => m.read.has(x)).length, readOf: pagesOf(shippedGuide().guide).length };
}

/** The private half of a person's own page. */
export async function ownPart(db: Db, p: Principal): Promise<OwnPart> {
  const m = await mineOf(db, p);
  const closest = BADGES.filter((b) => !b.surprise && !b.retired && isMetal(b))
    .map((b) => rowOf(b, m))
    .flatMap((r) => (r.next && r.next.count > 0 && r.next.count < r.next.need ? [{ art: r.art, does: r.does, next: r.next }] : []))
    .sort((a, b) => b.next.count / b.next.need - a.next.count / a.next.need)
    .slice(0, FEW_CLOSEST);
  return { closest, year: await yearOf(db, p.userId, m), tried: triedOf(m) };
}

/** One open first for a chief of staff to offer, in the words that wait in the box; none once its set is done. */
export async function chiefTry(db: Db, p: Principal): Promise<{ readonly art: BadgeArt; readonly ask: string } | undefined> {
  if ((await badgeHub(db, p.orgId)).state !== 'on') return undefined;
  const [rows, has] = await Promise.all([db.query<{ badge: string }>('select badge from badge_awards where user_id = $1 and level = 1 and round = 0', [p.userId]), haves(db, p)]);
  const held = new Set(rows.map((r) => r.badge));
  const f = FIRSTS.find((x) => shows(x, held, has) && x.set === 'Meet your chief of staff' && 'ask' in x.start && !held.has(x.id) && !CHIEF_ASKS.some((a) => 'ask' in x.start && x.start.ask === a));
  return f && 'ask' in f.start ? { art: pinOf(f, false), ask: f.start.ask } : undefined;
}

/** How many firsts stand at the end of a guide page. */
const ON_PAGE = 3;
/** The firsts a page of the guide teaches, the ones still open first: their pins stand at the page's end. */
export async function pageFirsts(db: Db, p: Principal, page: string): Promise<FirstRow[]> {
  if ((await badgeHub(db, p.orgId)).state !== 'on') return [];
  const features = new Set(shippedGuide().pages.get(page)?.features ?? []);
  const near = (f: First): boolean => (f.features?.some((x) => features.has(x)) ?? false) || ('at' in f.start && f.start.at.split('#')[0] === guideHref(shippedGuide(), page));
  const here = [...FIRSTS.filter(near), ...FIRSTS.filter((f) => !near(f) && SET_PAGES[f.set] === page)];
  if (!here.length) return [];
  const [mine, has] = await Promise.all([db.query<{ badge: string }>('select badge from badge_awards where user_id = $1 and badge = any($2::text[])', [p.userId, here.map((f) => f.id)]), haves(db, p)]);
  const held = new Set(mine.map((r) => r.badge));
  return here.filter((f) => shows(f, held, has)).sort((a, b) => Number(held.has(a.id)) - Number(held.has(b.id))).slice(0, ON_PAGE).map((f) => ({ art: pinOf(f, held.has(f.id)), does: f.does, start: f.start }));
}

/** The badge the quiz of a part gives, as whoever just ended that quiz stands on it: earned once every page is read too. */
export async function partBadge(db: Db, p: Principal, book: GuideBook, run: string, end: Pick<QuizEnd, 'passed' | 'pages'>): Promise<ToldBadge | undefined> {
  if (book.key !== SHIPPED_KEY || (await badgeHub(db, p.orgId)).state !== 'on') return undefined;
  const row = await maybe<{ quiz: string }>(db, 'select quiz from guide_quizzes where id = $1 and user_id = $2', [run, p.userId]);
  const title = quizzesOf(book).find((q) => q.id === row?.quiz)?.title;
  const badge = BADGES.find((b) => 'count' in b.measure && b.measure.count === 'part-done' && b.measure.thing === title);
  return badge && { ...artOf(badge, end.passed && end.pages.read >= end.pages.of ? 1 : 0, 0), does: doesOf(badge) };
}
