/**
 * The card over a badge (VAN-5102): what it is for, how it is earned, what
 * each level asks for, how its holder stands, and how many people here have
 * it. It shows no more of a person than their page does: a badge they keep
 * back, or have not seen yet, has no card, and how far they are to the next
 * level is on their own alone.
 */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { calendarDay, dayOf } from '../day.ts';
import type { Badge, Shape } from './catalog.ts';
import type { First, Start } from './firsts.ts';
import { isMetal, roundOf } from './ladder.ts';
import { openRow, type BadgeRow } from './progress.ts';
import { badgeHub, badgeOf, badgesOf, firstOf, topsOf, type Hub } from './read.ts';
import { artOf, FOUNDER, levelWords, METALS, pinOf, RARE_WORD, shareWords, type BadgeArt, type ShownBadge, type ToldBadge, type Top } from './shown.ts';
import { doesOf } from './words.ts';

export interface BadgeCard {
  readonly art: BadgeArt;
  readonly mark?: ShownBadge['mark'];
  readonly rare?: true;
  /** The part of the guide it belongs to, and how it is earned: "Track work. Earned by doing". */
  readonly kind: string;
  readonly does: string;
  readonly levels: readonly { readonly name: string; readonly metal: number; readonly need: number; readonly got: boolean }[];
  /** How far its holder is to the next level: on their own card alone. */
  readonly next?: NonNullable<BadgeRow['next']>;
  readonly facts: readonly string[];
  readonly start?: Start;
}

/** Whose badge it is: a person's, as they or others see it, or nobody's, as the admins' list shows it. */
export type CardOf = { readonly user: string; readonly mine: boolean } | 'list';

const EARNED: Readonly<Record<Shape, string>> = { round: 'Earned by doing', seal: 'Earned by learning', star: 'Earned by mastering it', moment: 'Earned at one moment', steady: 'Earned by keeping it up', about: 'Earned with other badges' };
const kindOf = (b: Badge): string => `${b.part}. ${EARNED[b.shape]}`;
const kindOfFirst = (f: First): string => `A first, from ${f.set}`;

const levels = (b: Badge, round: number, level: number): BadgeCard['levels'] => (isMetal(b) ? roundOf(b, round).map((need, i) => ({ name: METALS[i + 1] ?? '', metal: i + 1, need, got: i < level })) : []);

/** How many people here have it, in a sentence; nothing while there is one person to count. */
function shared(holders: number, hub: Hub, what: 'badge' | 'one', rare = false): string[] {
  if (hub.people < 2) return [];
  if (!holders) return ['Nobody here has it yet. The first is still open'];
  return [`${rare ? `${RARE_WORD}. ` : ''}${shareWords(holders, hub.people)} ${hub.people < 100 && holders === 1 ? 'has' : 'have'} this ${what}`];
}

/** What makes the holder's own stand out here, said whole. */
function standing(t: Top, metal: boolean, hub: Hub, mine: boolean): string[] {
  if (hub.people < 2) return [];
  if (t.any <= 1) return [mine ? 'You are the only one here who has it' : 'The only person here who has it'];
  if (t.first) return [`${mine ? 'You were the first here' : 'The first person here'} to ${metal ? 'get this far' : 'earn it'}. That stays ${mine ? 'yours' : 'theirs'} for good`];
  return t.holders <= 1 ? ['Nobody else here is this far'] : [];
}

/** The card of a badge a person holds. */
function heldCard(shown: ShownBadge | ToldBadge, t: Top | undefined, hub: Hub, mine: boolean): BadgeCard | undefined {
  const { does, ...art } = shown;
  if (shown.id === FOUNDER) return { art, kind: 'Given, never earned', does, levels: [], facts: 'at' in shown && shown.at ? [`Given ${calendarDay(dayOf(new Date(shown.at)))}`] : [] };
  const first = firstOf.get(shown.id);
  const badge = badgeOf.get(shown.id.split(':')[0]!);
  if (!t || !(first ?? badge)) return undefined;
  const on = calendarDay(dayOf(t.at));
  if (!badge) return { art, kind: kindOfFirst(first!), does, levels: [], facts: [`Done ${on}`, ...shared(t.any, hub, 'one')] };
  const { mark, rare } = shown as ShownBadge;
  const metal = isMetal(badge);
  return {
    art,
    ...(mark ? { mark } : {}),
    ...(rare ? { rare } : {}),
    kind: kindOf(badge),
    does,
    levels: levels(badge, t.round, t.level),
    facts: [metal ? `${levelWords(badge, t.round, t.level)} since ${on}` : `Earned ${on}`, ...standing(t, metal, hub, mine), ...(t.any <= 1 ? [] : shared(t.any, hub, 'badge', rare))],
  };
}

const holdersOf = async (db: Db, orgId: string, id: string): Promise<number> => (await db.query<{ holders: number }>('select holders from badge_holders where org_id = $1 and badge = $2 and round = 0 and level = 1', [orgId, id]))[0]?.holders ?? 0;

/** One badge or first, for the card over it. `opens` is the spaces the reader may open. Nothing for one the reader is shown nowhere. */
export async function badgeCard(db: Db, p: Principal, id: string, of: CardOf, opens: ReadonlySet<string>): Promise<BadgeCard | undefined> {
  const hub = await badgeHub(db, p.orgId);
  const badge = badgeOf.get(id);
  const first = firstOf.get(id);
  if (of === 'list') {
    const facts = shared(await holdersOf(db, p.orgId, id), hub, badge ? 'badge' : 'one');
    if (badge) return { art: artOf(badge, isMetal(badge) ? 3 : 1, 0), kind: kindOf(badge), does: doesOf(badge), levels: levels(badge, 0, 3), facts };
    return first && { art: pinOf(first, true), kind: kindOfFirst(first), does: first.does, levels: [], facts };
  }
  if (hub.state !== 'on') return undefined;
  const [all, tops] = await Promise.all([badgesOf(db, p.orgId, of.user, { mine: of.mine, opens }), topsOf(db, p.orgId, of.user)]);
  const shown = all?.badges.find((b) => b.id === id) ?? all?.firsts.find((f) => f.id === id);
  const held = shown && heldCard(shown, tops.find((t) => t.badge === id), hub, of.mine);
  // How far they are is the person's alone, and one earned once has nowhere further to go.
  if (held && (!of.mine || !badge || !isMetal(badge))) return held;
  if (!of.mine) return undefined;
  if (first) return { art: pinOf(first, false), kind: kindOfFirst(first), does: first.does, levels: [], facts: shared(await holdersOf(db, p.orgId, id), hub, 'one'), start: first.start };
  const row = badge && (await openRow(db, p, badge));
  if (held) return { ...held, ...(row?.next ? { next: row.next } : {}) };
  // A surprise stays one until it is earned.
  if (!badge || !row || row.surprise || badge.retired) return undefined;
  return { art: row.art, kind: kindOf(badge), does: row.does, levels: levels(badge, 0, 0), facts: shared(row.holders, hub, 'badge'), ...(row.next ? { next: row.next } : {}), ...(row.start ? { start: row.start } : {}) };
}
