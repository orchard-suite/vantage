/**
 * How one person works a desk's queue over thirty days (VAN-3094), beside
 * the middle of everyone who works it, never in order and never by name.
 * Theirs, and for whoever runs the desk: a start for a talk, so what may
 * explain a number stands beside it. The words beside the numbers follow
 * fixed rules from the same cases.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { dayOf, dayStartOf } from '../../day.ts';
import { awaySince } from '../away.ts';
import { handsOf } from '../hand.ts';
import { waysOf } from '../playbook/answers.ts';
import { listed } from '../playbook/words.ts';
import { capital, countWord } from '../team-shape.ts';
import { NOTHING, readCalls, type CatalogCases } from './catalog.ts';
import type { Customer } from '../customers/shape.ts';
import { customersOf } from '../customers/whose.ts';
import { daysAt, inDays, type NumbersDesk } from './look.ts';
import { knownIn, shareOf } from './numbers.ts';
import { recordOf, type Case, type DeskRecord } from './record.ts';
import { takeCases, takesOn } from './takes.ts';
import { DAYS, FEW, middle, ofText, percent, shareText, type PersonNumbers, type PersonRow, type What } from './shape.ts';

const DAY_MS = 86_400_000;
/** Fewer cases than this say nothing of how a person works. */
const ENOUGH = 5;
/** The middle of fewer people than this is nobody's middle; someone who reads their own sees one of more, so it tells them of no one colleague. */
const PEOPLE = 3;
const PEOPLE_OWN = 5;
/** A share this many hundredths worse than the middle is worth a talk. */
const WORSE = 10;

/** How a page speaks of the person: by name, or to them. */
interface Voice {
  readonly who: string;
  readonly is: string;
  readonly was: string;
  readonly does: string;
  readonly their: string;
}
const YOU: Voice = { who: 'you', is: 'are', was: 'were', does: 'do', their: 'your' };
const named = (who: string): Voice => ({ who, is: 'is', was: 'was', does: 'does', their: 'their' });

interface Row {
  readonly what: What;
  readonly label: string;
  /** What is compared: how many went well, how many there were, or the middle of how long they took. */
  readonly by: 'share' | 'count' | 'middle';
  /** A share of what went wrong, where less is better. */
  readonly turned?: true;
  readonly line: (cases: readonly Case[]) => string;
  readonly see: (cases: readonly Case[]) => string | undefined;
  /** What to ask about it, when it stands out. */
  readonly ask: (v: Voice) => string;
  readonly well: string;
  /** It is counted from the calls, so there is no row without them. */
  readonly calls?: true;
}

const n = (x: number, one: string, many = `${one}s`): string | undefined => (x ? `${x.toLocaleString('en-US')} ${x === 1 ? one : many}` : undefined);
const bad = (cases: readonly Case[]): number => cases.filter((c) => !c.good).length;
const lateOf = (cases: readonly Case[]): string | undefined => n(bad(cases), 'late', 'late');

const ROWS: readonly Row[] = [
  { what: 'next', label: 'Took the next one owed', by: 'share', line: (c) => `Of ${c.length === 1 ? 'one pick' : `${c.length.toLocaleString('en-US')} picks`}${bad(c) ? '. The rest were picked from further down' : ''}`, see: (c) => n(bad(c), 'pick'), ask: ({ who }) => `What makes ${who} pass by the one that is owed first?`, well: 'taking the next one owed' },
  { what: 'easy', label: 'Took an easy one while a High waited', by: 'count', line: () => 'Solved in two messages of ours or fewer', see: (c) => n(bad(c), 'pick'), ask: ({ who, is }) => `${capital(is)} ${who} sure what to do with a High one?`, well: 'taking the High ones' },
  { what: 'took', label: 'Took the calls offered', by: 'share', calls: true, line: (c) => ofText(shareOf(c)), see: (c) => n(bad(c), 'call'), ask: ({ who, is }) => `What ${is} ${who} in the middle of when the phone rings?`, well: 'taking calls' },
  { what: 'rang', label: 'Free, and let it ring on', by: 'count', calls: true, line: () => 'On no other call when it rang', see: (c) => n(bad(c), 'call'), ask: ({ who, was }) => `${capital(was)} ${who} away from the desk when it rang?`, well: 'picking up' },
  { what: 'callback', label: 'Called back in time', by: 'share', calls: true, line: (c) => ofText(shareOf(c)), see: lateOf, ask: ({ who, does }) => `When in the day ${does} ${who} call people back?`, well: 'call backs' },
  { what: 'word', label: 'Wrote when they said they would', by: 'share', line: (c) => ofText(shareOf(c)), see: lateOf, ask: ({ who, does }) => `What ${does} ${who} promise, and for when?`, well: 'keeping a promise' },
  { what: 'messages', label: 'Messages before it was solved', by: 'middle', line: () => 'Half took this many or fewer', see: (c) => n(c.length, 'solved', 'solved'), ask: ({ who }) => `What could ${who} ask in the first message?`, well: 'answers in few messages' },
  { what: 'back', label: 'Came back after it was solved', by: 'share', turned: true, line: (c) => `${bad(c).toLocaleString('en-US')} of ${c.length.toLocaleString('en-US')}`, see: (c) => n(bad(c), 'ticket'), ask: ({ who, does }) => `How ${does} ${who} know that something is solved?`, well: 'answers that hold' },
];

/** What a row compares for one person; none while they have too few cases to say. */
function valueOf(r: Row, cases: readonly Case[]): number | undefined {
  if (r.by === 'count') return bad(cases);
  if (cases.length < ENOUGH) return undefined;
  if (r.by === 'middle') return middle(cases.flatMap((c) => c.size ?? []));
  return percent(turned(r, cases));
}
const turned = (r: Row, cases: readonly Case[]): { readonly good: number; readonly of: number } => (r.turned ? { good: bad(cases), of: cases.length } : shareOf(cases));

interface Stat {
  readonly row: Row;
  readonly cases: readonly Case[];
  readonly mine?: number;
  readonly desk?: number;
  readonly tone: PersonRow['tone'];
}

/** How a number stands beside the middle of the desk: pure. */
export function toneOf(by: Row['by'], lessIsBetter: boolean, mine: number | undefined, desk: number | undefined): PersonRow['tone'] {
  if (mine === undefined || desk === undefined) return 'plain';
  const worse = lessIsBetter ? mine - desk : desk - mine;
  if (by === 'share' ? worse >= WORSE : worse >= 2 && mine >= desk * 1.5) return 'warn';
  return by === 'share' && worse <= 0 ? 'ok' : 'plain';
}

/** Each row for one person, beside the middle of the people of the desk: pure. */
export function statsOf(cases: readonly Case[], person: string, people: readonly string[], own: boolean, calls: boolean): Stat[] {
  return ROWS.filter((r) => calls || !r.calls).map((row): Stat => {
    const all = cases.filter((c) => c.what === row.what);
    const of = (id: string): readonly Case[] => all.filter((c) => c.who === id);
    // Only who did that kind of work at all counts toward its middle.
    const did = people.filter((id) => (row.what === 'easy' ? cases.some((c) => c.what === 'next' && c.who === id) : row.what === 'rang' ? cases.some((c) => c.what === 'took' && c.who === id) : true));
    const values = did.flatMap((id) => valueOf(row, of(id)) ?? []);
    const desk = values.length >= (own ? PEOPLE_OWN : PEOPLE) && (row.by === 'count' || all.length >= FEW) ? middle(values) : undefined;
    const mine = valueOf(row, of(person));
    return { row, cases: of(person), ...(mine === undefined ? {} : { mine }), ...(desk === undefined ? {} : { desk }), tone: toneOf(row.by, row.by !== 'share' || row.turned === true, mine, desk) };
  });
}

const figure = (x: number): string => String(Math.round(x * 10) / 10);

function rowOf({ row, cases, desk, tone }: Stat): PersonRow {
  const mine = row.by === 'count' ? String(bad(cases)) : !cases.length ? 'None' : row.by === 'middle' ? figure(middle(cases.flatMap((c) => c.size ?? [])) ?? 0) : shareText(turned(row, cases));
  // A count that says it all already needs no second one under it.
  const line = !cases.length && row.by !== 'count' ? 'Nothing to count yet' : row.by === 'share' && cases.length < FEW && row.what !== 'next' ? '' : row.line(cases);
  const see = row.see(cases);
  return { what: row.what, label: row.label, line, mine, tone, ...(desk === undefined ? {} : { desk: `${figure(desk)}${row.by === 'share' ? '%' : ''}` }), ...(see ? { see } : {}) };
}

/** What may explain the numbers, before anyone judges them: pure. */
function judge({ who: name, was, their }: Voice, cases: readonly Case[], people: readonly string[], person: string, customers: ReadonlyMap<string, Customer>, record: DeskRecord, off: number): string[] {
  const passed = cases.filter((c) => c.what === 'next' && c.who === person && !c.good);
  const by = new Map<string, number>();
  for (const c of passed) {
    const who = customers.get(c.of)?.name;
    if (who) by.set(who, (by.get(who) ?? 0) + 1);
  }
  const top = [...by].sort((a, b) => b[1] - a[1])[0];
  const near = passed.filter((c) => (c.size ?? 0) <= 3).length;
  const solved = (id: string): number => cases.filter((c) => c.what === 'messages' && c.who === id).length;
  const usual = middle(people.map(solved)) ?? 0;
  const high = [...record.tickets.values()].filter((t) => t.owners.at(-1)?.id === person);
  const highs = high.filter((t) => t.high).length;
  return [
    ...(off ? [`${capital(name)} ${was} off ${off === 1 ? 'one working day' : `${countWord(off)} working days`}.`] : []),
    ...(top && passed.length >= ENOUGH && top[1] * 5 >= passed.length * 2 ? [`${capital(countWord(top[1]))} of the ${countWord(passed.length)} picks from further down were for ${top[0]}.`] : []),
    ...(passed.length >= ENOUGH && near * 2 >= passed.length ? [`${capital(countWord(near))} of the ${countWord(passed.length)} picks were second or third in line.`] : []),
    ...(people.length >= PEOPLE && solved(person) >= usual * 1.25 && solved(person) >= usual + ENOUGH ? [`${capital(name)} solved ${solved(person)} tickets, where ${figure(usual)} is the middle of the desk.`] : []),
    ...(high.length >= ENOUGH && highs * 3 >= high.length ? [`${capital(countWord(highs))} of ${their} ${countWord(high.length)} tickets were High.`] : []),
  ];
}

/** What to ask about, the furthest from the middle first: pure. */
function worth(v: Voice, stats: readonly Stat[]): string[] {
  const late = stats.find((s) => s.row.what === 'word')!.cases.filter((c) => !c.good);
  const sameDay = late.filter((c) => c.said !== undefined && c.due !== undefined && dayOf(c.said) === dayOf(c.due)).length;
  const words = late.length >= ENOUGH && sameDay * 2 > late.length ? `${capital(countWord(sameDay))} of the ${countWord(late.length)} late words were promised for the same day. ${capital(v.is)} ${v.who} promising too soon?` : undefined;
  return stats.filter((s) => s.tone === 'warn').slice(0, 2).map((s) => (s.row.what === 'word' && words ? words : s.row.ask(v)));
}

/** How one person worked a desk's queue. */
export async function personNumbersOf(ctx: AppContext, p: Principal, desk: NumbersDesk, person: string, name: string, before: number, now = Date.now()): Promise<PersonNumbers> {
  const db = ctx.dbRead;
  const days = daysAt(before, now);
  const ways = await waysOf(db, p.orgId, [desk.id]);
  const [record, takes, calls, hands, away] = await Promise.all([
    recordOf(db, p.orgId, [desk.id], days.from, now),
    takesOn(db, [desk.id], days.from, days.to),
    readCalls(ctx, p, [{ id: desk.id, slug: desk.slug, name: desk.name, standing: 'reader' }], ways, days.from, days.to, now),
    handsOf(db, desk.id),
    awaySince(db, [desk.id], dayOf(days.from)),
  ]);
  const catalog: CatalogCases = calls ?? NOTHING;
  const cases = [...record.cases, ...takeCases(takes, record), ...catalog.cases].filter((c) => inDays(days, c));
  const people = hands.map((h) => h.id);
  const stats = statsOf(cases, person, people, person === p.userId, calls !== undefined);
  const passed = new Set(cases.flatMap((c) => (c.what === 'next' && c.who === person && !c.good ? [c.of] : [])));
  const customers = await customersOf(ctx, p, [...record.tickets.values()].filter((t) => passed.has(t.id)), knownIn(catalog));
  const cal = ways.get(desk.id)!.calendar;
  // Each day of the window, the day it ends on too.
  const off = Array.from({ length: DAYS }, (_, i) => dayOf(days.to - i * DAY_MS)).filter((day) => away.some((a) => a.userId === person && a.starts <= day && a.back > day) && cal.between(+dayStartOf(day), +dayStartOf(day) + DAY_MS) > 0).length;
  const v = person === p.userId ? YOU : named(name);
  const well = stats.filter((s) => s.tone === 'ok').map((s) => s.row.well);
  return {
    rows: stats.map(rowOf),
    judge: judge(v, cases, people, person, customers, record, off),
    ask: worth(v, stats),
    ...(well.length ? { well: `${capital(listed(well))}.` } : {}),
    middle: stats.some((s) => s.desk !== undefined),
  };
}
