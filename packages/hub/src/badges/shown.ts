/**
 * A badge as a page draws it (VAN-5102): its art, the marks it wears, and
 * the few words under it. The hub works all of it out, so every place that
 * shows a badge says the same of it. Pure but for its types, so the app
 * shares them.
 */
import type { Badge, Part, Shape } from './catalog.ts';
import type { First } from './firsts.ts';
import { isMetal, stepsOf } from './ladder.ts';

export const METALS = ['', 'Bronze', 'Silver', 'Gold'] as const;
/** The founding badge's own name in every list; it is given, so it is in no catalog. */
export const FOUNDER = 'founding-member';

export interface BadgeArt {
  readonly id: string;
  readonly name: string;
  readonly part: Part;
  /** A first is a pin; the founding badge is a crest. */
  readonly look: Shape | 'pin' | 'crest';
  readonly icon: string;
  /** 0 is not earned: its outline. */
  readonly level: number;
  /** It has levels, which its dots count; one earned once wears gold. */
  readonly metal: boolean;
  /** How many times prestige was pressed on it. */
  readonly stars: number;
}

/** A badge with what it is for, in a line. */
export interface ToldBadge extends BadgeArt {
  readonly does: string;
}

export interface ShownBadge extends ToldBadge {
  /** "Prestige 2, silver. The only one here". */
  readonly line: string;
  /** The first here to reach this, or the only one here who has. */
  readonly mark?: 'first' | 'only';
  readonly rare?: true;
  readonly at?: string;
}

/** Where one person stands on one badge: the highest level they were given. */
export interface Top {
  readonly badge: string;
  readonly round: number;
  readonly level: number;
  readonly need: number;
  readonly at: Date;
  readonly first: boolean;
  /** How many people here hold this level, and how many hold the badge at all. */
  readonly holders: number;
  readonly any: number;
}

/** "Prestige 2, silver", "Gold", or nothing for one that is earned once. */
export function levelWords(badge: Pick<Badge, 'levels'>, round: number, level: number): string {
  if (badge.levels.length < 2) return '';
  const metal = METALS[level] ?? '';
  return round ? `Prestige ${round}, ${metal.toLowerCase()}` : metal;
}

/** A share of the people here, never a name: a count below a hundred of them, and a percent from there. */
export function shareWords(holders: number, people: number): string {
  if (people < 100) return `${holders} of ${people} ${people === 1 ? 'person' : 'people'} here`;
  const pct = (100 * holders) / people;
  return `${holders && pct < 1 ? 'Fewer than 1' : Math.round(pct)}% of people here`;
}

/** How much a badge stands out: how far it was climbed, and how few people here came as far. */
export const standsOut = (badge: Badge, t: Top, people: number): number => stepsOf(badge, t.round, t.level) + Math.log2(Math.max(1, people) / Math.max(1, t.holders));

export const RARE_WORD = 'Rare';

/** What makes it special here, in a few words; nothing while the person is the only one who could. */
function special(t: Top, people: number, rare: boolean): { readonly mark?: 'first' | 'only'; readonly words: string } {
  if (people < 2) return { words: '' };
  if (t.any <= 1) return { mark: 'only', words: 'The only one here' };
  if (t.holders <= 1) return { mark: 'first', words: 'Nobody else here is this far' };
  if (t.first) return { mark: 'first', words: 'First here' };
  return { words: rare ? RARE_WORD : '' };
}

export const artOf = (b: Badge, level: number, stars: number): BadgeArt => ({ id: b.id, name: b.name, part: b.part, look: b.shape, icon: b.icon, level, metal: isMetal(b), stars });
export const pinOf = (f: First, held: boolean): BadgeArt => ({ id: f.id, name: f.name, part: f.part, look: 'pin', icon: f.icon, level: held ? 1 : 0, metal: false, stars: 0 });

/** A held badge, whole. `does` is what it was earned for. */
export function shownBadge(b: Badge, t: Top, people: number, rare: boolean, does: string): ShownBadge {
  const s = special(t, people, rare);
  const line = [levelWords(b, t.round, t.level), s.words].filter(Boolean).join('. ');
  return { ...artOf(b, t.level, t.round), line, does, ...(s.mark ? { mark: s.mark } : {}), ...(rare ? { rare: true as const } : {}), at: t.at.toISOString() };
}

/** The order badges stand in: what stands out most first, then the only one here, then a first here, then the newest. */
export const byStanding = (people: number) => (a: { readonly badge: Badge; readonly top: Top }, b: { readonly badge: Badge; readonly top: Top }): number =>
  standsOut(b.badge, b.top, people) - standsOut(a.badge, a.top, people) || Number(b.top.any <= 1) - Number(a.top.any <= 1) || Number(b.top.first) - Number(a.top.first) || b.top.at.getTime() - a.top.at.getTime();
