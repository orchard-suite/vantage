/**
 * The numbers of a service desk as its pages show them (VAN-5108 point 3).
 * Each number is a count of cases, and the cases are what opens when
 * someone presses it, so the two never say different things. Pure, so the
 * hub that counts and the page that draws say the same words.
 */
import { lengthText } from '../rows.ts';

/** What a number counts. */
export const WHATS = ['first', 'word', 'solve', 'chase', 'calls', 'callback', 'again', 'mail', 'mailback', 'solved', 'back', 'messages', 'time', 'age', 'came', 'next', 'easy', 'took', 'rang'] as const;
export type What = (typeof WHATS)[number];

/** Each number as its page names it. */
export const WHAT_WORDS: Readonly<Record<What, string>> = {
  first: 'First replies on time',
  word: 'Kept our next word',
  solve: 'Solved in time',
  chase: 'Quiet customers asked again in time',
  calls: 'Calls answered',
  callback: 'Missed callers who heard back in time',
  again: 'Called again in 2 days',
  mail: 'Mail that reaches the shared address',
  mailback: 'Mail answered in time',
  solved: 'Said it was solved',
  back: 'Came back after it was solved',
  messages: 'Messages before it was solved',
  time: 'Where a ticket spends its time',
  age: 'How old the open tickets are',
  came: 'Tickets that came in',
  next: 'Took the next one owed',
  easy: 'Took an easy one while a High waited',
  took: 'Took the calls offered',
  rang: 'Free, and let it ring on',
};

/** How many of how many. */
export interface Share {
  readonly good: number;
  readonly of: number;
}

/** Fewer cases than this say nothing as a share, so they show as a count. */
export const FEW = 20;

/** The share in whole hundredths; all and none are said only when they are true. */
export const percent = ({ good, of }: Share): number => (good === of ? 100 : good === 0 ? 0 : Math.min(99, Math.max(1, Math.round((100 * good) / of))));

export const isFew = (s: Share): boolean => s.of < FEW;
export const ofText = (s: Share): string => `${s.good.toLocaleString('en-US')} of ${s.of.toLocaleString('en-US')}`;
/** A share as it stands alone: 91%, or 9 of 12 while there are few. */
export const shareText = (s: Share): string => (!s.of ? 'None' : isFew(s) ? ofText(s) : `${percent(s)}%`);

/** The middle of a list: half are this or less. */
export function middle(values: readonly number[]): number | undefined {
  if (!values.length) return undefined;
  const all = [...values].sort((a, b) => a - b);
  const at = (all.length - 1) / 2;
  return (all[Math.floor(at)]! + all[Math.ceil(at)]!) / 2;
}

/** A length of working time as a number reads it: 12 min, 1 h 50, 2.1 working days. */
export function spanText(ms: number, dayHours: number): string {
  const days = ms / 3_600_000 / dayHours;
  if (days < 1) return lengthText(ms, dayHours);
  const n = days < 10 ? Math.round(days * 10) / 10 : Math.round(days);
  return `${n} working ${n === 1 ? 'day' : 'days'}`;
}

/** One of the numbers that stand at the top, by the desk's own pick. */
export interface Tile {
  readonly what: What;
  readonly big: string;
  readonly line: string;
}

/** A tile of a share, beside what it was in the same time before. */
export const shareTile = (what: What, now: Share, before: Share, of = ''): Tile => ({
  what,
  big: shareText(now),
  line: [now.of ? (isFew(now) ? of.trim().replace(/^who/, 'Of those who') : `${ofText(now)}${of}`) : 'Nothing to count yet', before.of ? `Was ${shareText(before)}` : ''].filter(Boolean).join('. '),
});

/** A sentence under a number, with the cases it opens. */
export interface Says {
  readonly what: What;
  /** The part that matters, in bold, between what comes before and after it. */
  readonly parts: readonly [string, string, string];
}

/** Where the time of the solved tickets went. */
export interface SpentShare {
  /** Each part as a page says it: a share, or while few are solved the time itself. */
  readonly parts: readonly { readonly who: 'us' | 'customer' | 'other'; readonly size: number; readonly text: string }[];
  /** Half were solved in this long. */
  readonly half: string;
  readonly of: number;
}

/** One desk in a list of several, with the rule each number counts by. */
export interface DeskLine {
  readonly name: string;
  readonly slug: string;
  readonly href: string;
  readonly cells: readonly { readonly what: What; readonly text: string; readonly rule?: string }[];
}

/** Customer mail over twelve weeks: how many there were, and how many reached the shared address. */
export interface MailShare {
  /** One for each four weeks in a row, the oldest first. */
  readonly points: readonly (Share & { readonly from: string; readonly to: string })[];
  readonly goal: number;
  readonly customers: readonly { readonly key: string; readonly name: string; readonly now: Share }[];
}

export interface CustomerLine {
  readonly key: string;
  readonly name: string;
  readonly tickets: number;
  /** None where the estate keeps no calls. */
  readonly calls?: number;
  readonly again?: number;
  readonly solve: Share;
  readonly asks?: string;
}

/** What is read once the page stands: what the estate's catalog holds, and the customers it names. */
export interface LiveNumbers {
  readonly calls?: Tile;
  readonly says: readonly Says[];
  readonly mail?: MailShare;
  readonly customers: readonly CustomerLine[];
  /** How many more customers there were than the list names. */
  readonly more: number;
  /** The calls answered by each desk, by its space. */
  readonly desks: Readonly<Record<string, string>>;
}

/** One case behind a number. */
export interface CaseLine {
  readonly id: string;
  readonly title: string;
  readonly href?: string;
  /** When, and how it went, in whole sentences. */
  readonly line: string;
  readonly good: boolean;
  /** What may explain it. */
  readonly why: readonly string[];
  /** Whose it was; only for who runs the desk. */
  readonly who?: string;
}

export interface Cases {
  readonly title: string;
  /** What counts, by the desk's own rule. */
  readonly rule?: string;
  readonly cases: readonly CaseLine[];
  readonly total: number;
  readonly good: number;
}

/** A row of how one person works the queue. */
export interface PersonRow {
  readonly what: What;
  readonly label: string;
  readonly line: string;
  readonly mine: string;
  readonly tone: 'ok' | 'warn' | 'plain';
  /** The middle of the desk's people; none while too few of them have one. */
  readonly desk?: string;
  /** What opens the cases; none when there are none. */
  readonly see?: string;
}

/** How one person worked the queue, and what to have in mind before a talk about it. */
export interface PersonNumbers {
  readonly rows: readonly PersonRow[];
  readonly judge: readonly string[];
  readonly ask: readonly string[];
  readonly well?: string;
  /** Enough people work the desk for a middle to say something. */
  readonly middle: boolean;
}

/** The page of one desk's numbers, or of every desk of the reader, and the same many times thirty days before. */
export const numbersHref = (slug: string, { all = false, before = 0 }: { readonly all?: boolean; readonly before?: number } = {}): string => `/desk/numbers/${encodeURIComponent(slug)}${ask({ ...(all ? { all: '1' } : {}), ...(before ? { before: String(before) } : {}) })}`;
/** The page of how one person works a desk. */
export const personHref = (slug: string, person: string, before = 0): string => `/desk/team/${encodeURIComponent(slug)}/${encodeURIComponent(person)}${ask(before ? { before: String(before) } : {})}`;
export const ask = (q: Readonly<Record<string, string>>): string => (Object.keys(q).length ? `?${new URLSearchParams(q)}` : '');

export const DAYS = 30;
/** How many windows back the pages go. */
export const BEFORE_MAX = 5;
