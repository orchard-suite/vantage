/**
 * A desk's team as its page shows it (VAN-5108): who is free, who is on a
 * call, who is off, and what each has. Pure, so the hub that reads it and
 * the page that draws it say the same words.
 */
import { dayOf, minuteText } from '../day.ts';
import { dayWord, type DeskRow } from './rows.ts';

/** What a phone system says of a person. */
export const STATUSES = ['free', 'call', 'busy', 'away', 'off'] as const;
export type Status = (typeof STATUSES)[number];

export interface TeamPerson {
  readonly id: string;
  /** As the hub names them: their address, or their name. */
  readonly who: string;
  /** What a change names them by; none for someone who left the desk and still has tickets on it. */
  readonly email?: string;
  readonly me?: true;
  /** Off, as they or the manager said: the first day they work again, and who covers. */
  readonly off?: { readonly back: string; readonly cover?: string };
  /** They have the hub open now. */
  readonly here?: true;
  /** The ticket of this desk they have open. */
  readonly open?: { readonly title: string; readonly href: string };
  /** What they said to customers today, and what was solved of theirs. */
  readonly messages: number;
  readonly solved: number;
}

/** A person as the catalog tells them: their calls of today, the one they are on, and their status. */
export interface LivePerson {
  readonly calls: number;
  readonly call?: { readonly since: string; readonly with?: string };
  readonly is?: Status;
  readonly since?: string;
  readonly back?: string;
}

/** One hour of the day over the days counted. */
export interface CallHour {
  readonly hour: number;
  readonly answered: number;
  /** It rang someone, and nobody picked up. */
  readonly missed: number;
  readonly nobody: number;
}

export interface CallHours {
  readonly hours: readonly CallHour[];
  readonly days: number;
  /** What they say, the part that matters first. */
  readonly lead: string;
  readonly rest: string;
}

/** Something a manager should look at today, and why. */
export interface Need {
  readonly id: string;
  readonly title: string;
  readonly line: string;
  readonly act: { readonly label: string } & ({ readonly href: string } | { readonly cover: string } | { readonly rows: readonly string[] });
}

/** Someone who answers a desk's phones, as the hub names them. */
export interface OnPhones {
  readonly who: string;
  readonly me?: true;
}

/** What the page reads of the catalog once it stands. */
export interface TeamLive {
  /** Missed calls and customer mail the desk owes. */
  readonly rows: readonly DeskRow[];
  readonly people: Readonly<Record<string, LivePerson>>;
  /** None when the desk names no phone queue. */
  readonly calls?: CallHours;
  readonly needs: readonly Need[];
}

const MINUTE = 60_000;

/** Whether a person is there to work now, as far as anything says. */
export const isOn = (p: Pick<TeamPerson, 'off' | 'here'>, live: LivePerson | undefined): boolean => live?.call !== undefined || (!p.off && live?.is !== 'off' && (p.here === true || (live?.is !== undefined && live.is !== 'away')));

const until = (back: string | undefined, now: number): string => (back && back > dayOf(now) ? `Off until ${dayWord(back, now)}` : 'Off');

/** A person's status in a few words. `opens` is when the desk next works, while it is closed. */
export function statusOf(p: Pick<TeamPerson, 'off' | 'here'>, live: LivePerson | undefined, opens: string | undefined, now: number): { readonly text: string; readonly tone: 'call' | 'free' | 'plain' } {
  const call = live?.call?.since ?? (live?.is === 'call' ? live.since : undefined);
  if (live?.call || live?.is === 'call') return { text: call ? `On a call, ${Math.max(1, Math.round((now - Date.parse(call)) / MINUTE))} min` : 'On a call', tone: 'call' };
  if (p.off) return { text: until(p.off.back, now), tone: 'plain' };
  if (live?.is === 'off') return { text: until(live.back, now), tone: 'plain' };
  if (live?.is === 'busy') return { text: 'Busy', tone: 'plain' };
  if (p.here || live?.is === 'free') return { text: 'Free', tone: 'free' };
  if (opens) return { text: dayOf(Date.parse(opens)) === dayOf(now) ? `Off until ${minuteText(opens)}` : until(dayOf(Date.parse(opens)), now), tone: 'plain' };
  return { text: 'Away', tone: 'plain' };
}

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'] as const;
/** A small count as a word, as a sentence says it. */
export const countWord = (n: number): string => NUMBERS[n] ?? n.toLocaleString('en-US');
export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** An hour of the day on a clock's face: 12, 1, 4. */
export const hourText = (h: number): string => String(h % 12 || 12);
