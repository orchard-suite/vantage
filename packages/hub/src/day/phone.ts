/**
 * A call to a queue as a person's day tells it: who took it, or that the
 * team owes a call, and how they were reached. Plain data and words, so
 * the page, the text form, and the hub read one shape.
 */

/** A call queue the person answers, runs, or both. */
export interface Line {
  readonly id: string;
  readonly name: string;
  readonly mine: boolean;
  readonly owned: boolean;
}

/** How a missed caller was reached: someone dialed them, someone mailed them, or they called again and got through. */
export type ReachedBy = 'phone' | 'mail' | 'check';

export interface PhoneCall {
  /** The queue it came to. */
  readonly line: string;
  readonly lineName: string;
  /** Whether it is the person's own: they took it, it rang them, or it was missed on a queue they answer. */
  readonly mine: boolean;
  /** Whether it came to a queue the person runs. */
  readonly owned: boolean;
  readonly how: 'took' | 'peer' | 'missed';
  /** The first name of the teammate who took it. */
  readonly by?: string;
  /** Whole minutes of talk, one at the least. */
  readonly minutes?: number;
  /** The caller's number, whole; none for a colleague calling on Teams. */
  readonly number?: string;
  /** The customer the caller is with, by name; none when nobody knows. */
  readonly customer?: string;
  /** Nobody has said who this number is, and the person may. */
  readonly who?: true;
  /** Which call of this number it is within two days, from the second. */
  readonly again?: number;
  /** A missed call: whether it rang anyone at all, and whether the caller left a voicemail. */
  readonly rang?: boolean;
  readonly voicemail?: boolean;
  /** A missed call nobody has reached yet, and when it stops being owed. */
  readonly owed?: boolean;
  readonly until?: string;
  /** How a missed caller was reached, by whom, and for how long they talked; `unheard` when the call back rang out. */
  readonly reached?: { readonly at?: string; readonly how: ReachedBy; readonly by?: string; readonly minutes?: number; readonly unheard?: true };
}

/** A caller's number as a person reads it: a North American one in its own form, any other as it was sent. */
export function numberText(n: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(n);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : n;
}

/** Opens a call to a number in Teams, which asks before it dials. */
export const dialHref = (number: string): string => `https://teams.microsoft.com/l/call/0/0?users=${encodeURIComponent(`4:${number}`)}`;

/** How a missed caller was reached, in a few words beside its mark. */
export function reachedText(r: NonNullable<PhoneCall['reached']>): string {
  if (r.how === 'mail') return r.by ? `${r.by} emailed` : 'emailed';
  if (r.how === 'check') return 'called again';
  if (r.unheard) return r.by ? `${r.by} called, no answer` : 'called, no answer';
  const long = r.minutes ? `, ${r.minutes} min` : '';
  return r.by ? `${r.by} called${long}` : `called back${long}`;
}
