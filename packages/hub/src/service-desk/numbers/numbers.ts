/**
 * The numbers of some desks over thirty days (VAN-5108 point 3). What the
 * tickets say comes with the page; what the estate's catalog says, and the
 * customers it names, are read after it. Each number is a count of cases
 * (record.ts, catalog.ts). A number of several desks says by which rule each
 * of them counts, and nothing here compares people.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { bookOf, standsOf, type Stand } from '../playbook/book.ts';
import { waysOf } from '../playbook/answers.ts';
import { QUESTIONS } from '../playbook/questions.ts';
import { playsIn, typesIn } from '../playbook/plays-store.ts';
import { joinCases, NOTHING, readCalls, readMail, type CatalogCases } from './catalog.ts';
import type { Customer } from '../customers/shape.ts';
import { customersOf } from '../customers/whose.ts';
import { daysAt, inDays, type Days, type NumbersDesk } from './look.ts';
import { recordOf, type Case, type DeskRecord } from './record.ts';
import { DAYS, FEW, middle, numbersHref, ofText, shareText, shareTile, spanText, type CustomerLine, type DeskLine, type LiveNumbers, type MailShare, type Says, type Share, type SpentShare, type Tile, type What } from './shape.ts';
import type { MyDesk } from '../roster.ts';

const DAY_MS = 86_400_000;
/** How many weeks the mail is counted over, and how many of them one point of it counts. */
export const MAIL_WEEKS = 12;
const POINT_WEEKS = 4;
const WEEK_MS = 7 * DAY_MS;
/** The share of customer mail that should reach a desk's own address. */
const MAIL_GOAL = 80;
/** The most customers a list names. */
const MOST = 50;

export const shareOf = (cases: readonly Case[]): Share => ({ good: cases.filter((c) => c.good).length, of: cases.length });
const sizes = (cases: readonly Case[]): number[] => cases.flatMap((c) => (c.size === undefined ? [] : [c.size]));

/** The numbers a desk may look at, by what each counts. */
const PICKS = ['first', 'word', 'calls', 'solved', 'age'] as const satisfies readonly What[];

/** The question whose answer says what counts. */
const RULED: Partial<Record<What, string>> = { first: 'answer', word: 'hears', solve: 'solve', chase: 'chase', calls: 'hours', callback: 'call-back', solved: 'asked' };

/** The rule a desk counts a number by, in its Playbook's words. */
export function ruleOf(stands: readonly Stand[], what: What): string | undefined {
  const s = stands.find((x) => x.q.id === RULED[what]);
  return s ? (s.own?.each ? 'A time for each group' : s.q.short(s.answer, () => '')) : undefined;
}

const SAYS_OF: Partial<Record<What, string>> = { solved: ' who answered' };

/** One number at the top: pure. */
export function tileOf(what: What, cases: readonly Case[], days: Days, dayHours: number): Tile | undefined {
  const all = cases.filter((c) => c.what === what);
  if (what === 'age') {
    // How old a ticket is can only be told of the ones open now.
    if (days.before) return undefined;
    const ages = sizes(all);
    return ages.length ? { what, big: spanText(middle(ages)!, dayHours), line: `Half of the ${ages.length.toLocaleString('en-US')} are older. The oldest is ${spanText(Math.max(...ages), dayHours)}` } : { what, big: 'None', line: 'Nothing is open' };
  }
  const before = daysAt(days.before + 1, days.to + days.before * DAYS * DAY_MS);
  return shareTile(what, shareOf(all.filter((c) => inDays(days, c))), shareOf(all.filter((c) => inDays(before, c))), SAYS_OF[what]);
}

const PARTS = [
  ['us', 'with us'],
  ['customer', 'with the customer'],
  ['other', 'with another team'],
] as const;

/** Where the time of the tickets solved in these days went: pure. Each part is rounded so that they sum to a hundred. */
export function spentOf(record: DeskRecord, days: Days, dayHours: number): SpentShare | undefined {
  const solved = record.cases.filter((c) => c.what === 'time' && inDays(days, c));
  const spent = solved.flatMap((c) => record.tickets.get(c.of)?.spent ?? []);
  const sums = PARTS.map(([who, word]) => ({ who, word, ms: spent.reduce((n, s) => n + s[who], 0) }));
  const all = sums.reduce((n, x) => n + x.ms, 0);
  if (!all) return undefined;
  const exact = sums.map((x) => (100 * x.ms) / all);
  const whole = exact.map(Math.floor);
  const left = 100 - whole.reduce((a, b) => a + b, 0);
  for (const i of exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]).slice(0, left).map(([, i]) => i)) whole[i]!++;
  const few = solved.length < FEW;
  return { parts: sums.map((x, i) => ({ who: x.who, size: x.ms / all, text: `${few ? (x.ms ? spanText(x.ms / solved.length, dayHours) : 'No time') : `${whole[i]}%`} ${x.word}` })), half: spanText(middle(sizes(solved))!, dayHours), of: solved.length };
}

const timesText = (n: number): string => (n === 0 ? 'never' : n === 1 ? 'once' : `${n.toLocaleString('en-US')} times`);

/** What the tickets say besides, a sentence for each thing: pure. */
export function saysOfTickets(record: DeskRecord, days: Days): Says[] {
  const of = (what: What): Case[] => record.cases.filter((c) => c.what === what && inDays(days, c));
  const [solved, back, chase] = [of('messages'), shareOf(of('back')), shareOf(of('chase'))];
  const theirs = solved.flatMap((c) => record.tickets.get(c.of)?.words.theirs ?? []);
  return [
    ...(solved.length ? [{ what: 'messages', parts: ['In the middle case we wrote ', timesText(Math.round(middle(sizes(solved))!)), ` before it was solved, and the customer wrote ${timesText(Math.round(middle(theirs)!))} more.`] } satisfies Says] : []),
    ...(back.of ? [{ what: 'back', parts: ['', `${(back.of - back.good).toLocaleString('en-US')} of ${back.of.toLocaleString('en-US')}`, ' came back after they were solved.'] } satisfies Says] : []),
    ...(chase.of ? [{ what: 'chase', parts: ['Customers who went quiet were asked again in time in ', ofText(chase), chase.of === 1 ? ' case.' : ' cases.'] } satisfies Says] : []),
  ];
}

/** How soon a missed caller, and a customer's mail to one person, heard back: pure. */
export function saysOfCatalog(cases: readonly Case[], days: Days, dayHours: number): Says[] {
  const say = (what: What, who: string, word: string): Says[] => {
    const all = cases.filter((c) => c.what === what && inDays(days, c));
    const half = middle(sizes(all));
    const share = shareOf(all);
    if (!all.length) return [];
    return half === undefined ? [{ what, parts: ['', ofText(share), ` ${word}.`] }] : [{ what, parts: [`${who} in `, spanText(half, dayHours), ` in the middle case. ${ofText(share)} ${word}.`] }];
  };
  return [...say('callback', 'A missed caller hears back', 'heard back in time'), ...say('mailback', "A customer's mail to one person's own mailbox is answered", 'were answered in time')];
}

/** Which numbers these desks look at, in the order of the Playbook. */
function picksOf(books: readonly (readonly Stand[])[]): What[] {
  const picked = new Set(books.flatMap((b) => b.find((s) => s.q.id === 'numbers')?.answer.pick ?? QUESTIONS.find((q) => q.id === 'numbers')!.usual));
  return PICKS.filter((w) => picked.has(w));
}

export interface DeskNumbers {
  /** What stands at the top, by the desk's own pick; the calls are read after the page. */
  readonly picks: readonly What[];
  readonly tiles: readonly Tile[];
  readonly says: readonly Says[];
  readonly spent?: SpentShare;
  /** Each desk by itself, by name, when there is more than one. */
  readonly desks?: readonly DeskLine[];
  /** Older tickets were left out of the count. */
  readonly cut?: true;
}

const standing = (d: NumbersDesk): MyDesk => ({ id: d.id, slug: d.slug, name: d.name, standing: 'reader' });

/** What the tickets of these desks say. */
export async function numbersOf(ctx: AppContext, orgId: string, desks: readonly NumbersDesk[], before: number, now = Date.now()): Promise<DeskNumbers> {
  const db = ctx.dbRead;
  const days = daysAt(before, now);
  const [record, books] = await Promise.all([recordOf(db, orgId, desks.map((d) => d.id), days.from - DAYS * DAY_MS, now), Promise.all(desks.map(async (d) => standsOf(await bookOf(db, orgId, { id: d.id, desk: true }))))]);
  const picks = picksOf(books);
  const hours = record.ways.get(desks[0]!.id)!.calendar.dayHours;
  const spent = spentOf(record, days, hours);
  const line = (d: NumbersDesk, i: number): DeskLine => ({
    name: d.name,
    slug: d.slug,
    href: numbersHref(d.slug, { before }),
    cells: picks.flatMap((what) => {
      const rule = ruleOf(books[i]!, what);
      const tile = what === 'calls' ? undefined : tileOf(what, record.cases.filter((c) => c.desk === d.id), days, record.ways.get(d.id)!.calendar.dayHours);
      return what !== 'calls' && !tile ? [] : [{ what, text: tile?.big ?? '', ...(rule ? { rule } : {}) }];
    }),
  });
  return { picks, tiles: picks.flatMap((w) => (w === 'calls' ? [] : (tileOf(w, record.cases, days, hours) ?? []))), says: saysOfTickets(record, days), ...(spent ? { spent } : {}), ...(desks.length > 1 ? { desks: desks.map(line) } : {}), ...(record.cut ? { cut: true as const } : {}) };
}

/** Customer mail by four weeks in a row, and by customer over the newest four: pure. */
export function mailShareOf(mails: readonly Case[], subjects: CatalogCases['subjects'], from: number): MailShare | undefined {
  if (!mails.length) return undefined;
  const week = (c: Case): number => Math.floor((c.at - from) / WEEK_MS);
  const points = Array.from({ length: MAIL_WEEKS - POINT_WEEKS + 1 }, (_, i) => ({ ...shareOf(mails.filter((c) => week(c) >= i && week(c) < i + POINT_WEEKS)), from: new Date(from + i * WEEK_MS).toISOString(), to: new Date(from + (i + POINT_WEEKS) * WEEK_MS).toISOString() }));
  const late = mails.filter((c) => week(c) >= MAIL_WEEKS - POINT_WEEKS);
  const by = new Map<string, { readonly name: string; readonly cases: Case[] }>();
  for (const c of late) {
    const who = subjects.get(c.of)?.customer;
    if (who) (by.get(who.key) ?? by.set(who.key, { name: who.name, cases: [] }).get(who.key)!).cases.push(c);
  }
  return { points, goal: MAIL_GOAL, customers: [...by].map(([key, x]) => ({ key, name: x.name, now: shareOf(x.cases) })).sort((a, b) => b.now.of - a.now.of || a.name.localeCompare(b.name)) };
}

/** What a desk's customers asked for and how it went, by who asked most: pure. `asks` names what a ticket is about. */
export function customerLines(record: DeskRecord, calls: CatalogCases | undefined, customers: ReadonlyMap<string, Customer>, asks: (ticket: string) => string | undefined, days: Days): CustomerLine[] {
  const by = new Map<string, { readonly name: string; tickets: number; calls: number; again: number; readonly solve: Case[]; readonly asks: Map<string, number> }>();
  const at = (c: Customer) => by.get(c.key) ?? by.set(c.key, { name: c.name, tickets: 0, calls: 0, again: 0, solve: [], asks: new Map() }).get(c.key)!;
  for (const c of record.cases) {
    const who = inDays(days, c) ? customers.get(c.of) : undefined;
    if (!who) continue;
    if (c.what === 'solve') at(who).solve.push(c);
    if (c.what !== 'came') continue;
    at(who).tickets++;
    const what = asks(c.of);
    if (what) at(who).asks.set(what, (at(who).asks.get(what) ?? 0) + 1);
  }
  for (const c of calls?.cases ?? []) {
    const who = inDays(days, c) ? calls!.subjects.get(c.of)?.customer : undefined;
    if (!who || c.what !== 'again') continue;
    at(who).calls++;
    if (!c.good) at(who).again++;
  }
  return [...by]
    .map(([key, x]): CustomerLine => {
      const top = [...x.asks].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      return { key, name: x.name, tickets: x.tickets, ...(calls ? { calls: x.calls, again: x.again } : {}), solve: shareOf(x.solve), ...(top ? { asks: top[0] } : {}) };
    })
    .sort((a, b) => b.tickets + (b.calls ?? 0) - a.tickets - (a.calls ?? 0) || a.name.localeCompare(b.name));
}

/** What a ticket is about in a word or two: the list of steps it follows, else its type. */
export async function asksOf(ctx: AppContext, orgId: string, record: DeskRecord, desks: readonly string[]): Promise<(ticket: string) => string | undefined> {
  const all = await Promise.all(desks.map(async (id) => [id, await playsIn(ctx.dbRead, orgId, id), await typesIn(ctx.dbRead, orgId, id)] as const));
  const plays = new Map(all.flatMap(([, x]) => x.map((y) => [y.id, y.title] as const)));
  const types = new Map(all.map(([id, , x]) => [id, new Map(x.map((t) => [t.name, t.title]))] as const));
  return (id) => {
    const t = record.tickets.get(id);
    return t && ((t.play ? plays.get(t.play) : undefined) ?? (t.type ? types.get(t.desk)?.get(t.type) : undefined));
  };
}

/** What the catalog names, by address and by key. */
export const knownIn = (c: CatalogCases): { readonly byAddress: ReadonlyMap<string, Customer>; readonly byKey: ReadonlyMap<string, Customer> } => ({ byAddress: c.known, byKey: new Map([...c.subjects.values()].flatMap((s) => (s.customer ? [[s.customer.key, s.customer] as const] : []))) });

/** What the estate's catalog says of these desks, and their customers. */
export async function liveNumbersOf(ctx: AppContext, p: Principal, desks: readonly NumbersDesk[], before: number, now = Date.now()): Promise<LiveNumbers> {
  const db = ctx.dbRead;
  const days = daysAt(before, now);
  const ids = desks.map((d) => d.id);
  const ways = await waysOf(db, p.orgId, ids);
  const own = desks.map(standing);
  const mailFrom = days.to - MAIL_WEEKS * WEEK_MS;
  const [record, calls, mail] = await Promise.all([recordOf(db, p.orgId, ids, days.from, now), readCalls(ctx, p, own, ways, days.from - DAYS * DAY_MS, days.to, now), readMail(ctx, p, own, ways, mailFrom, days.from, days.to, now)]);
  const counted = new Set(record.cases.flatMap((c) => ((c.what === 'came' || c.what === 'solve') && inDays(days, c) ? [c.of] : [])));
  const asked = [...record.tickets.values()].filter((t) => counted.has(t.id));
  const [customers, asks] = await Promise.all([customersOf(ctx, p, asked, knownIn(joinCases([mail ?? NOTHING, calls ?? NOTHING]))), asksOf(ctx, p.orgId, record, ids)]);
  const hours = ways.get(ids[0]!)!.calendar.dayHours;
  const lines = customerLines(record, calls, customers, asks, days);
  const tile = calls ? tileOf('calls', calls.cases, days, hours) : undefined;
  const share = mail ? mailShareOf(mail.cases.filter((c) => c.what === 'mail'), mail.subjects, mailFrom) : undefined;
  return {
    ...(tile ? { calls: tile } : {}),
    says: saysOfCatalog([...(calls?.cases ?? []), ...(mail?.cases ?? [])], days, hours),
    ...(share ? { mail: share } : {}),
    customers: lines.slice(0, MOST),
    more: Math.max(0, lines.length - MOST),
    desks: calls ? Object.fromEntries(desks.map((d) => [d.slug, shareText(shareOf(calls.cases.filter((c) => c.what === 'calls' && c.desk === d.id && inDays(days, c))))])) : {},
  };
}

