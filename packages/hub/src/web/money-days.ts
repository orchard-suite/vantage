/**
 * A month of AI money, day by day: what the gateway counted, what each
 * person's computers sent Tally, and what their agents reported, for every
 * person and app, and how a page says a day, a month, and a sum of dollars.
 */
import type { GatewayKey } from '../money/gateway.ts';
import type { MachinePerson } from '../money/machines.ts';
import type { MoneyFacts } from './money-data.ts';
import { monthName } from './spend-words.ts';

/** Whole dollars, as the room shows them: `<$1` for a little, `$0` for nothing. */
export function whole(n: number): string {
  if (n > 0 && n < 1) return '<$1';
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

/** Whole dollars for rows that add up to the rounded whole, or to `to` where a figure beside them said it: largest remainder, rows under a dollar left as they are. */
export function wholes(values: readonly number[], to?: number): number[] {
  const big = values.map((v, i) => ({ v, i })).filter((x) => x.v >= 1);
  const target = Math.round((to ?? values.reduce((s, v) => s + v, 0)) - values.filter((v) => v < 1).reduce((s, v) => s + v, 0));
  const out = values.map((v) => (v >= 1 ? Math.floor(v) : v));
  let left = target - big.reduce((s, x) => s + Math.floor(x.v), 0);
  for (const x of [...big].sort((a, b) => b.v - Math.floor(b.v) - (a.v - Math.floor(a.v)))) {
    if (left <= 0) break;
    out[x.i]! += 1;
    left -= 1;
  }
  return out;
}

/** The month's days, YYYY-MM-DD: up to today in this month, every day in one gone by. */
export function monthDays(month: string, today: string): { readonly all: readonly string[]; readonly shown: readonly string[] } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const all = Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  return { all, shown: today.startsWith(month) ? all.filter((d) => d <= today) : all };
}

export const dayName = (day: string): string => `${monthName(day.slice(0, 7)).slice(0, 3)} ${Number(day.slice(8))}`;

/** A YYYY-MM as its whole month name, with its year when `year` is set: December, December 2026. */
export const fullMonth = (key: string, year = false): string => new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 15)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC', ...(year ? { year: 'numeric' } : {}) });

/** A gateway key's name: a person's, from the hub's members, else an app's, from the key's own words. */
export function appName(key: string): string {
  const parts = key.split('--').filter(Boolean);
  if (parts.at(-2) === 'vantage' && parts.at(-1) === 'sprout') return 'Sprout, this hub';
  if (parts.length >= 4) return parts.slice(-2).join(' ');
  return (parts.at(-1) ?? key).replace(/-(prod|production|dev|test|stage|staging)$/, '').replaceAll('-', ' ');
}

/** One row's days: what the gateway counted and what was reported, by day. */
export interface Line {
  readonly name: string;
  /** The hub member, when it is one. */
  readonly id?: string;
  readonly app: boolean;
  readonly used: Map<string, number>;
  /** What the person's machines sent Tally. */
  readonly mach: Map<string, number>;
  readonly rep: Map<string, number>;
  /** Each day's agent starts: how many, how many sent a cost, and how many started without their instructions. */
  readonly runs: Map<string, { runs: number; priced: number; unstacked: number }>;
}

const sum = (m: ReadonlyMap<string, number>): number => [...m.values()].reduce((s, v) => s + v, 0);
export const usedOf = (l: Line): number => sum(l.used);
export const repOf = (l: Line): number => sum(l.rep);
export const machOf = (l: Line): number => sum(l.mach);
/** Every person and app with use, machine work, reports, or runs in the month, people first, each by what they used. */
export function linesOf(f: Pick<MoneyFacts, 'members' | 'gateway' | 'days'>, keys: readonly GatewayKey[], machines: readonly MachinePerson[] = []): Line[] {
  const byEmail = new Map(f.members.flatMap((m) => (m.email ? [[m.email, m] as const] : [])));
  const byName = new Map(f.members.map((m) => [m.name.toLowerCase(), m]));
  const byId = new Map(f.members.map((m) => [m.id, m]));
  const people = new Map<string, Line>();
  const line = (k: string, name: string, id?: string): Line => {
    let l = people.get(k);
    if (!l) people.set(k, (l = { name, ...(id ? { id } : {}), app: false, used: new Map(), mach: new Map(), rep: new Map(), runs: new Map() }));
    return l;
  };
  const apps: Line[] = [];
  for (const k of keys) {
    if (k.person) {
      const m = byEmail.get(k.person);
      const l = m ? line(m.id, m.name, m.id) : line(`@${k.person}`, k.person.split('@')[0]!);
      for (const [d, v] of k.days) l.used.set(d, (l.used.get(d) ?? 0) + v);
    } else apps.push({ name: appName(k.key), app: true, used: new Map(k.days), mach: new Map(), rep: new Map(), runs: new Map() });
  }
  // A machine's person is a member by email, else by name; else their email, their owner's name, or the machines themselves.
  for (const p of machines) {
    const m = p.person.includes('@') ? byEmail.get(p.person) : byName.get(p.person.toLowerCase());
    const l = m ? line(m.id, m.name, m.id) : p.person.includes('@') ? line(`@${p.person}`, p.person.split('@')[0]!) : line(`~${p.person || p.machines.join(', ')}`, p.person || p.machines.join(', '));
    for (const [d, v] of p.days) l.mach.set(d, (l.mach.get(d) ?? 0) + v);
  }
  // Against a gateway's count, only work paid by the token: a subscription's passes no gateway.
  const read = f.gateway.state === 'read';
  for (const d of f.days) {
    const l = line(d.person, byId.get(d.person)?.name ?? 'A person', d.person);
    const rep = read ? d.metered : d.usd;
    if (rep > 0) l.rep.set(d.day, rep);
    if (d.runs) l.runs.set(d.day, { runs: d.runs, priced: d.priced, unstacked: d.unstacked });
  }
  const order = (a: Line, b: Line): number => usedOf(b) - usedOf(a) || machOf(b) - machOf(a) || repOf(b) - repOf(a) || a.name.localeCompare(b.name);
  return [...[...people.values()].sort(order), ...apps.sort(order)];
}
