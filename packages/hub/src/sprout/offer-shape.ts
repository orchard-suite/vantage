/**
 * The card for work a chat hands to an agent of its own (ORC-0069 point 3),
 * as the hub writes it and the chat draws it: the work, what a run of it
 * may spend, how many of the person's runs go at once, and where the work
 * is kept. Nothing here reaches past the page, so both sides share it.
 */

/** The work a card carries: what Sprout wrote, and what its person may change. */
export interface OfferWork {
  readonly title: string;
  /** What must be true when it is done, one line each. */
  readonly done: readonly string[];
  /** What the chat held that the agent needs, in Sprout's words. */
  readonly brief?: string;
  /** The template that makes it, by name. */
  readonly template: string;
}

/** A list the work may be kept in: one of a space's, or the person's own tasks. */
export interface OfferPlace {
  /** The list's address, `shop/work`. */
  readonly id: string;
  /** How a person reads it: "Shop, in Team work" or "Your own tasks". */
  readonly name: string;
  /** Why work kept here would not start at once. */
  readonly waits?: string;
}

/** What the hub knows as the card shows: what the person may pick, and what would hold the work. */
export interface OfferFacts {
  /** Each template the person may hand work to, by what it makes. */
  readonly makers: readonly { readonly name: string; readonly title: string }[];
  /** What the work may spend unless its person says otherwise, in US dollars. */
  readonly usd: number;
  /** How many of the person's runs go now, of how many may at once. */
  readonly runs: { readonly at: number; readonly of: number };
  readonly places: readonly OfferPlace[];
  /** Where it is kept unless its person says otherwise, by its address. */
  readonly place: string;
  /** Why it would not start at once, wherever it is kept. */
  readonly waits?: string;
}

/** What a card says when it is raised. */
export interface OfferCard {
  readonly work: OfferWork;
  readonly facts: OfferFacts;
}

/** What its person sends with Start: each line as they left it. */
export interface OfferPress {
  readonly title: string;
  readonly done: readonly string[];
  readonly brief?: string | undefined;
  readonly template: string;
  readonly usd: number;
  readonly place: string;
}

/** How a card ended: the work started, it waits its turn, it is kept but could not start, or its person said not now. */
export type OfferOutcome = 'started' | 'waits' | 'stuck' | 'dropped';
export const OFFER_OUTCOMES: readonly OfferOutcome[] = ['started', 'waits', 'stuck', 'dropped'];

export interface OfferEnd {
  readonly outcome: OfferOutcome;
  /** The work's title as it was started. */
  readonly title: string;
  /** One sentence on how it stands. */
  readonly text: string;
  /** Its page, once it is written. */
  readonly href?: string;
}

/** The most a person may let one piece of work spend, in US dollars. */
export const OFFER_USD_MAX = 1000;
export const OFFER_BRIEF_MAX = 4000;

type Fields = Readonly<Record<string, unknown>>;
const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (o: Fields, k: string): boolean => typeof o[k] === 'string';
const optStr = (o: Fields, k: string): boolean => o[k] === undefined || str(o, k);
const num = (o: Fields, k: string): boolean => typeof o[k] === 'number' && Number.isFinite(o[k]);
const every = (v: unknown, fits: (x: Fields) => boolean): boolean => Array.isArray(v) && v.every((x: unknown) => isObject(x) && fits(x));

/** Whether a value is the facts of a card, whole. */
export const isOfferFacts = (v: unknown): v is OfferFacts =>
  isObject(v) && every(v['makers'], (m) => str(m, 'name') && str(m, 'title')) && num(v, 'usd') && isObject(v['runs']) && num(v['runs'], 'at') && num(v['runs'], 'of') && every(v['places'], (p) => str(p, 'id') && str(p, 'name') && optStr(p, 'waits')) && str(v, 'place') && optStr(v, 'waits');

/** Whether a value is a card, whole. */
export function isOfferCard(v: unknown): v is OfferCard {
  if (!isObject(v) || !isObject(v['work'])) return false;
  const w = v['work'];
  return str(w, 'title') && Array.isArray(w['done']) && w['done'].every((d) => typeof d === 'string') && optStr(w, 'brief') && str(w, 'template') && isOfferFacts(v['facts']);
}

/** Whether a value says how a card ended, whole. */
export const isOfferEnd = (v: unknown): v is OfferEnd => isObject(v) && OFFER_OUTCOMES.includes(v['outcome'] as OfferOutcome) && str(v, 'title') && str(v, 'text') && optStr(v, 'href');
