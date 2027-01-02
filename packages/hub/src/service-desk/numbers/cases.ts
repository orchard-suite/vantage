/**
 * The cases behind a number (VAN-5108 point 3), the ones that went wrong
 * first, each with what may explain it: whoever had it was off, the day was
 * busy, it waited on other work, or nobody had it. Whoever runs the desk
 * reads whose each was. Who reads the numbers alone is told which customer
 * it was and how it went, and never the ticket.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { atText, dayOf } from '../../day.ts';
import { badRequest, HttpError } from '../../http.ts';
import { ownerLabels } from '../../tracking/owner.ts';
import { itemHref } from '../../web/item-href.ts';
import { namesFor } from '../../web/people.ts';
import { awaySince, type Away } from '../away.ts';
import { bookOf, standsOf } from '../playbook/book.ts';
import { listed } from '../playbook/words.ts';
import { lengthText } from '../rows.ts';
import { capital, countWord } from '../team-shape.ts';
import { joinCases, NOTHING, readCalls, readMail, type CatalogCases, type Subject } from './catalog.ts';
import { customersOf } from '../customers/whose.ts';
import { daysAt, inDays, type NumbersDesk } from './look.ts';
import { knownIn, MAIL_WEEKS, ruleOf } from './numbers.ts';
import { hadBy, recordOf, type Case, type DeskRecord, type RecordTicket } from './record.ts';
import { takeCases, takesOn, type Take } from './takes.ts';
import { middle, spanText, WHAT_WORDS, type CaseLine, type Cases, type What } from './shape.ts';
import { waysOf } from '../playbook/answers.ts';

const DAY_MS = 86_400_000;
/** The most cases one list shows. */
const MOST = 100;
/** A day with this many times what is usual, and this many more, was a busy one. */
const BUSY = 1.5;
const BUSY_MORE = 5;

const CALLS: ReadonlySet<What> = new Set(['calls', 'callback', 'again', 'took', 'rang']);
const MAILS: ReadonlySet<What> = new Set(['mail', 'mailback']);
const TAKES: ReadonlySet<What> = new Set(['next', 'easy']);
/** What only says something of one person. */
export const PERSONAL: ReadonlySet<What> = new Set(['next', 'easy', 'took', 'rang']);
/** Lists whose cases are long or short, not right or wrong: the longest first. */
const LONG: ReadonlySet<What> = new Set(['time', 'messages', 'age']);

export interface CasesAsk {
  readonly what: What;
  /** One person's own, by id. */
  readonly who?: string | undefined;
  /** One customer's, by key. */
  readonly customer?: string | undefined;
  readonly before: number;
}

interface Told {
  readonly now: number;
  readonly hours: number;
  readonly ticket?: RecordTicket | undefined;
  readonly subject?: Subject | undefined;
  readonly take?: Take | undefined;
  readonly record: DeskRecord;
  /** People by id, where the reader is told whose a case was. */
  readonly names?: ((id: string) => string) | undefined;
}

const ordinal = (n: number): string => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
const times = (n: number): string => (n === 1 ? 'one message' : `${countWord(n)} messages`);

/** How one case went, in whole sentences: pure. */
export function lineOf(c: Case, t: Told): string {
  const at = (ms: number): string => atText(ms, dayOf(t.now));
  const span = (ms: number): string => lengthText(ms, t.hours);
  const due = (none: string, late: string): string => (c.open ? none : c.late === undefined ? '' : `${late} ${span(c.late)} late.`);
  const owed = (good: string, none: string, late: string): string => [c.due === undefined ? '' : `Due ${at(c.due)}.`, c.good ? good : due(none, late)].filter(Boolean).join(' ');
  switch (c.what) {
    case 'first':
      return owed(c.size === undefined ? 'Answered in time.' : `Answered in ${span(c.size)}.`, 'Nobody has answered yet.', 'The answer came');
    case 'word':
      return owed('We wrote in time.', 'We have not written yet.', 'Our word came');
    case 'chase':
      return owed('We asked again in time.', 'Nobody has asked again yet.', 'We asked again');
    case 'solve':
      return owed('Solved in time.', 'It is not solved yet.', 'It was solved');
    case 'back':
      return `Solved ${at(c.at)}. ${c.good ? 'It held.' : `It came back after ${span(c.size ?? 0)}.`}`;
    case 'messages':
      return `Solved ${at(c.at)}, after ${times(c.size ?? 0)} from us.`;
    case 'time': {
      const s = t.ticket?.spent;
      const parts = s ? ([['with us', s.us], ['with the customer', s.customer], ['with another team', s.other]] as const).filter(([, ms]) => ms > 0).map(([w, ms]) => `${spanText(ms, t.hours)} ${w}`) : [];
      return `Solved ${at(c.at)}, in ${spanText(c.size ?? 0, t.hours)}.${parts.length > 1 ? ` ${listed(parts)}.` : ''}`;
    }
    case 'solved':
      return c.good ? `They said so ${at(c.at)}.` : `They said ${at(c.at)} that it was not.`;
    case 'age':
      return `It came ${at(c.at)}, ${spanText(c.size ?? 0, t.hours)} ago.`;
    case 'came':
      return `It came ${at(c.at)}.`;
    case 'calls':
      return `They called ${at(c.at)}. ${c.good ? 'Somebody answered.' : t.subject?.rang?.length ? 'It rang, and nobody picked up.' : 'It rang nobody.'}`;
    case 'again':
      return `They called ${at(c.at)}.${c.good ? '' : ' They had called in the two days before.'}`;
    case 'callback':
      return `They called ${at(c.at)}. ${c.size !== undefined ? `We called back after ${span(c.size)}${c.late === undefined ? '' : `, ${span(c.late)} late`}.` : c.good ? 'We answered by mail.' : 'Nobody has called back.'}`;
    case 'mail': {
      const to = t.names && c.who ? `${t.names(c.who)}'s own mailbox` : "somebody's own mailbox";
      return `It came ${at(c.at)}, to ${c.good ? 'the shared address' : to}.`;
    }
    case 'mailback':
      return `It came ${at(c.at)}. ${c.size === undefined ? 'Nobody has answered.' : `We answered after ${span(c.size)}${c.late === undefined ? '' : `, ${span(c.late)} late`}.`}`;
    case 'next':
      return `Taken ${at(c.at)}. It was ${c.good ? 'first' : `${ordinal(c.size ?? 1)} of ${t.take?.free ?? c.size}`} in line.`;
    case 'easy': {
      const high = t.take?.high_id ? t.record.tickets.get(t.take.high_id)?.title : undefined;
      return `Taken ${at(c.at)}, while ${high ? `"${high}"` : 'a High ticket'} waited.`;
    }
    case 'took':
      return `They called ${at(c.at)}. ${c.good ? 'Answered.' : 'It rang, and nobody picked up.'}`;
    case 'rang':
      return `It rang ${at(c.at)}, and nobody picked up.`;
  }
}

interface Reasons {
  readonly away: readonly Away[];
  /** How many came in on each day, and how many is usual. */
  readonly load: ReadonlyMap<string, number>;
  readonly usual: number;
  readonly came: string;
  readonly catalog: CatalogCases;
}

/** What may explain a case that went wrong: pure. Each is a fact about that moment, and none of them a verdict. */
export function whyOf(c: Case, t: Told, r: Reasons): string[] {
  if (c.good) return [];
  const at = c.due ?? c.at;
  const day = dayOf(at);
  const off = c.who !== undefined && r.away.some((a) => a.userId === c.who && a.workspaceId === c.desk && a.starts <= day && a.back > day);
  const came = r.load.get(dayOf(c.at)) ?? 0;
  const owed = c.due !== undefined && t.ticket !== undefined;
  const held = owed ? new Set(t.ticket!.owners.filter((o) => o.id && o.at <= at).map((o) => o.id)).size : 0;
  const busy = c.what === 'calls' || c.what === 'took' || c.what === 'rang' ? [...r.catalog.subjects.values()].filter((s) => s.talk && s.talk[0] <= c.at && s.talk[1] > c.at).length : 0;
  return [
    ...(off ? [`${t.names ? t.names(c.who!) : 'Whoever had it'} was off that day.`] : []),
    ...(owed && hadBy(t.ticket!, at) === undefined ? ['Nobody had it then.'] : []),
    ...(held > 1 ? ['It had changed hands.'] : []),
    ...(owed && t.ticket!.works.some((w) => w.at <= at && (w.ended === undefined || w.ended > at)) ? ['Work it became was still open.'] : []),
    ...(busy ? [`${capital(countWord(busy))} other ${busy === 1 ? 'call was' : 'calls were'} going on.`] : []),
    ...(came >= r.usual * BUSY && came >= r.usual + BUSY_MORE ? [`It was a busy day: ${came} ${r.came} came in, and ${Math.round(r.usual)} is usual.`] : []),
  ];
}

/** How many came in on each day the desks worked, and the middle of them. */
function loadOf(all: readonly Case[], works: (day: number) => boolean, from: number, to: number): Pick<Reasons, 'load' | 'usual'> {
  const load = new Map<string, number>();
  for (const c of all) load.set(dayOf(c.at), (load.get(dayOf(c.at)) ?? 0) + 1);
  const days: number[] = [];
  for (let at = from; at < to; at += DAY_MS) if (works(at)) days.push(load.get(dayOf(at)) ?? 0);
  return { load, usual: middle(days) ?? 0 };
}

/** The cases behind one number of these desks. */
export async function casesOf(ctx: AppContext, p: Principal, desks: readonly NumbersDesk[], ask: CasesAsk, now = Date.now()): Promise<Cases> {
  const { what, who, customer } = ask;
  const db = ctx.dbRead;
  if (who === undefined ? PERSONAL.has(what) : false) throw badRequest(`${what} is one person's own number, so say whose`);
  // One person's own numbers are theirs, and whoever runs the desk reads them.
  if (who !== undefined && who !== p.userId && !desks.every((d) => d.names)) throw new HttpError(404, 'no such number');
  const ids = desks.map((d) => d.id);
  const days = daysAt(ask.before, now);
  const from = what === 'mail' ? days.to - MAIL_WEEKS * 7 * DAY_MS : days.from;
  const [ways, record, takes] = await Promise.all([waysOf(db, p.orgId, ids), recordOf(db, p.orgId, ids, days.from, now), TAKES.has(what) ? takesOn(db, ids, days.from, days.to) : []]);
  const own = desks.map((d) => ({ id: d.id, slug: d.slug, name: d.name, standing: 'reader' as const }));
  // A customer known by mail alone is found by the address they wrote from, so a list of one customer's tickets reads the mail too.
  const [calls, mail] = await Promise.all([CALLS.has(what) ? readCalls(ctx, p, own, ways, from, days.to, now) : undefined, MAILS.has(what) || (!CALLS.has(what) && (customer !== undefined || desks.some((d) => !d.opens))) ? readMail(ctx, p, own, ways, MAILS.has(what) ? from : days.to - MAIL_WEEKS * 7 * DAY_MS, days.from, days.to, now) : undefined]);
  const catalog = joinCases([calls ?? NOTHING, mail ?? NOTHING]);
  const all = (CALLS.has(what) || MAILS.has(what) ? catalog.cases : TAKES.has(what) ? takeCases(takes, record) : record.cases).filter((c) => c.what === what && inDays({ from, to: days.to }, c) && (who === undefined || c.who === who));
  const customers = await customersOf(ctx, p, [...new Set(all.flatMap((c) => record.tickets.get(c.of) ?? []))], knownIn(catalog));
  const whose = (c: Case) => catalog.subjects.get(c.of)?.customer ?? customers.get(c.of);
  const found = customer === undefined ? all : all.filter((c) => whose(c)?.key === customer);
  const shown = [...found].sort((a, b) => (LONG.has(what) ? (b.size ?? 0) - (a.size ?? 0) : Number(a.good) - Number(b.good)) || b.at - a.at).slice(0, MOST);
  const named = (desk: string): boolean => desks.find((d) => d.id === desk)?.names === true || who === p.userId;
  const people = [...new Set(shown.flatMap((c) => (c.who && named(c.desk) ? [c.who] : [])))];
  const [away, labels, name, books] = await Promise.all([awaySince(db, ids, dayOf(from)), ownerLabels(db, people.map((id) => ({ kind: 'user' as const, id }))), namesFor(db, p.orgId), Promise.all(desks.map(async (d) => standsOf(await bookOf(db, p.orgId, { id: d.id, desk: true }))))]);
  const nameIt = (id: string): string => (labels.get(`user:${id}`) ? name(labels.get(`user:${id}`)!).split(' ')[0]! : 'Somebody');
  const worked = (at: number): boolean => [...ways.values()].some((w) => w.calendar.between(at, Math.min(now, at + DAY_MS)) > 0);
  const reasons: Reasons = { away, catalog, came: CALLS.has(what) ? 'calls' : MAILS.has(what) ? 'mails' : 'tickets', ...loadOf(CALLS.has(what) ? catalog.cases.filter((c) => c.what === 'again') : MAILS.has(what) ? catalog.cases.filter((c) => c.what === 'mail') : record.cases.filter((c) => c.what === 'came' && inDays(days, c)), worked, from, days.to) };
  const takeAt = new Map(takes.map((t) => [`${t.item_id}:${+t.at}`, t]));
  const lines = shown.map((c): CaseLine => {
    const ticket = record.tickets.get(c.of);
    const subject = catalog.subjects.get(c.of);
    const desk = desks.find((d) => d.id === c.desk)!;
    const names = named(c.desk) ? nameIt : undefined;
    const told: Told = { now, hours: ways.get(c.desk)!.calendar.dayHours, ticket, subject, take: takeAt.get(`${c.of}:${c.at}`), record, names };
    const from_ = whose(c)?.name;
    return {
      id: c.id,
      title: ticket ? (desk.opens ? ticket.title : (from_ ?? 'A customer')) : what === 'mail' || what === 'mailback' ? (desk.opens ? `${from_ ?? subject!.from}: ${subject!.title}` : (from_ ?? 'A customer')) : (subject?.title ?? 'A call'),
      ...(ticket && desk.opens ? { href: itemHref(desk.slug, ticket.key) } : {}),
      line: lineOf(c, told),
      good: c.good,
      why: whyOf(c, told, reasons),
      ...(names && c.who && who === undefined ? { who: nameIt(c.who) } : {}),
    };
  });
  const rules = [...new Set(desks.flatMap((d, i) => { const r = ruleOf(books[i]!, what); return r ? [desks.length > 1 ? `${d.name}: ${r}` : r] : []; }))];
  const title = customer === undefined ? WHAT_WORDS[what] : `${WHAT_WORDS[what]}, ${found.length ? (whose(found[0]!)?.name ?? 'one customer') : 'one customer'}`;
  return { title, ...(rules.length ? { rule: `${rules.join('. ')}.` } : {}), cases: lines, total: found.length, good: found.filter((c) => c.good).length };
}
