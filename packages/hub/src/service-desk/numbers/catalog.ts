/**
 * What the estate's catalog says of a desk over a stretch of time (VAN-5108,
 * VAN-3224), as cases: the calls its phone queues took and lost, whether a
 * missed caller heard back, and whose mailbox customer mail came to. Read as
 * the person who looks, so it says what they may see, and kept nowhere. What
 * came while the desk was closed is nobody's miss.
 */
import type { AppContext } from '../../context.ts';
import { normalAddress } from '../../auth/address.ts';
import type { Principal } from '../../auth/principal.ts';
import { sha256 } from '../../crypto.ts';
import type { Db } from '../../db/db.ts';
import { every, numberAt, refsAt, some, textAt, textsAt, thingsOf, type Filter, type Ref, type Thing } from '../../day/calls/catalog.ts';
import { dayCalls, type DayCalls } from '../../day/calls/setting.ts';
import { numberText } from '../../day/phone.ts';
import { callerRelations, customerOf } from '../../day/sources/calls.ts';
import { byMachine } from '../../day/sources/microsoft-mail.ts';
import { bareSubject } from '../../tracking/mail-thread.ts';
import { asThey, readerFor, type Reader } from '../../widgets/panel/orrery.ts';
import { workspaceById } from '../../workspace-by-id.ts';
import { phonesOf } from '../calls.ts';
import { customerRef, wroteBack, wroteTo, type Wrote } from '../customers/known.ts';
import type { Customer } from '../customers/shape.ts';
import { callsGiven } from '../give.ts';
import { deskMail } from '../mail-setting.ts';
import { boxesOf, promisedBy } from '../mail.ts';
import type { DeskWay } from '../playbook/answers.ts';
import { staffOf, type MyDesk, type Staff } from '../roster.ts';
import type { Case } from './record.ts';

const DAY_MS = 86_400_000;
/** The same number again within this long is the same trouble. */
const AGAIN_MS = 2 * DAY_MS;
/** A stretch of time is not halved below this to read all of it. */
const SHORTEST_MS = 60_000;
/** Mail is read a week at a time. */
const WEEK_MS = 7 * DAY_MS;

/** What a call or a mail is, for the list of cases behind a number. */
export interface Subject {
  readonly title: string;
  readonly customer?: Customer;
  /** Nothing rang, or whom it rang, by id. */
  readonly rang?: readonly string[];
  /** From when to when somebody was on it. */
  readonly talk?: readonly [number, number];
}

export interface CatalogCases {
  readonly cases: readonly Case[];
  readonly subjects: ReadonlyMap<string, Subject>;
  /** Whose customer each address is, as the mail says it. */
  readonly known: ReadonlyMap<string, Customer>;
}

export const NOTHING: CatalogCases = { cases: [], subjects: new Map(), known: new Map() };

export const joinCases = (all: readonly CatalogCases[]): CatalogCases => ({ cases: all.flatMap((x) => x.cases), subjects: new Map(all.flatMap((x) => [...x.subjects])), known: new Map(all.flatMap((x) => [...x.known])) });

const iso = (at: number): string => new Date(at).toISOString();

/** Everything of a kind in a stretch of time. What the catalog will not hand over at once is read in halves, so nothing is left out of a count. */
export async function between(r: Reader, kind: string, field: string, from: number, to: number, ask: { readonly filter: readonly Filter[]; readonly fields: readonly string[]; readonly relations: readonly string[] }): Promise<readonly Thing[]> {
  const got = await asThey(() => thingsOf(r, kind, { ...ask, filter: every({ field, op: 'gte', value: iso(from) }, { field, op: 'lt', value: iso(to) }, ...ask.filter) }), { things: [], total: 0 });
  if (got.total <= got.things.length || to - from <= SHORTEST_MS) return got.things;
  const half = from + Math.floor((to - from) / 2);
  return (await Promise.all([between(r, kind, field, from, half, ask), between(r, kind, field, half, to, ask)])).flat();
}

/** Which of these people an address, or a person of the catalog, is. */
export function whoIs(staff: readonly Staff[]): (r: Ref | string | undefined) => string | undefined {
  const by = new Map(staff.flatMap((s) => s.addresses.map((a) => [normalAddress(a) ?? a, s.id] as const)));
  return (r) => by.get(normalAddress(typeof r === 'string' ? r : r?.key) ?? '');
}

interface CallFacts {
  readonly s: DayCalls;
  /** The desk each phone queue belongs to. */
  readonly desks: ReadonlyMap<string, string>;
  readonly ways: ReadonlyMap<string, DeskWay>;
  readonly who: ReturnType<typeof whoIs>;
  /** Whom a manager gave a missed call to. */
  readonly given: ReadonlyMap<string, string>;
  /** What the desks wrote to each person who called, by the catalog's key of them. */
  readonly wrote?: ReadonlyMap<string, readonly Wrote[]>;
}

const timeAt = (t: Thing, field: string): number | undefined => {
  const at = Date.parse(textAt(t, field) ?? '');
  return Number.isFinite(at) ? at : undefined;
};

/** The calls of some desks as cases: pure. */
export function callCases(calls: readonly Thing[], { s, desks, ways, who, given, wrote }: CallFacts, now: number): Pick<CatalogCases, 'cases' | 'subjects'> {
  const all = calls.flatMap((t) => {
    const at = timeAt(t, 'started_at');
    const desk = desks.get(refsAt(t, 'queue')[0]?.key ?? '');
    return at === undefined || !desk || textAt(t, 'outcome') === undefined ? [] : [{ t, at, desk, number: textAt(t, 'caller_number'), missed: textAt(t, 'outcome') === 'unanswered' }];
  });
  all.sort((a, b) => a.at - b.at);
  const people = (t: Thing, relation: string): string[] => [...new Set(refsAt(t, relation).flatMap((r) => who(r) ?? []))];
  const subjects = new Map<string, Subject>();
  const taken: { readonly id: string; readonly from: number; readonly to: number }[] = [];
  for (const { t, at, number } of all) {
    const from = timeAt(t, 'answered_at');
    const seconds = numberAt(t, 'talk_seconds');
    const to = timeAt(t, 'ended_at') ?? (from !== undefined && seconds !== undefined ? from + seconds * 1000 : undefined);
    const customer = customerRef(customerOf(t, s));
    subjects.set(`call:${t.key}`, { title: customer?.name ?? (number ? numberText(number) : 'A hidden number'), ...(customer ? { customer } : {}), rang: people(t, 'rang'), ...(from !== undefined && to !== undefined ? { talk: [from, to] as const } : {}) });
    if (from !== undefined && to !== undefined) for (const id of people(t, 'agents')) taken.push({ id, from, to });
  }
  const last = new Map<string, number>();
  const out: Case[] = [];
  for (const { t, at, desk, number, missed } of all) {
    const of = `call:${t.key}`;
    const { calendar: cal, rules } = ways.get(desk)!;
    const base = { of, desk, at };
    const [took, rang] = [people(t, 'agents'), people(t, 'rang')];
    if (number) {
      const before = last.get(number);
      out.push({ what: 'again', id: `again:${t.key}`, ...base, good: before === undefined || at - before > AGAIN_MS });
      last.set(number, at);
    }
    if (cal.between(at, at + 1) > 0) {
      out.push({ what: 'calls', id: `calls:${t.key}`, ...base, good: !missed, ...(took[0] ? { who: took[0] } : {}) });
      for (const id of missed ? rang : took) out.push({ what: 'took', id: `took:${t.key}:${id}`, ...base, good: !missed, who: id });
      // Someone on another call could not pick this one up.
      if (missed) for (const id of rang) if (!taken.some((x) => x.id === id && x.from <= at && x.to > at)) out.push({ what: 'rang', id: `rang:${t.key}:${id}`, ...base, good: false, who: id });
    }
    if (!missed || !number) continue;
    const due = cal.after(at, rules.call);
    if (due === undefined) continue;
    // Whoever read an answer on their ticket first was reached by it.
    const rung = timeAt(t, 'returned_at');
    const word = wroteBack(t, s.contact?.relation, at, wrote);
    const read = word && (rung === undefined || word.at < rung) ? word : undefined;
    const back = read?.at ?? rung;
    const by = read?.by ?? (rung !== undefined ? (who(refsAt(t, 'returned_by')[0]) ?? given.get(t.key)) : given.get(t.key));
    const mine = by ? { who: by } : {};
    if (back !== undefined) out.push({ what: 'callback', id: `callback:${t.key}`, ...base, good: back <= due, due, ...mine, size: cal.between(at, back), ...(back > due ? { late: cal.between(due, back) } : {}) });
    else if (textAt(t, 'callback') === 'emailed') out.push({ what: 'callback', id: `callback:${t.key}`, ...base, good: true, due, ...mine });
    // Whoever called again and was answered before the desk was due needs no call any more.
    else if (due <= now && !all.some((x) => !x.missed && x.number === number && x.at > at && x.at <= due)) out.push({ what: 'callback', id: `callback:${t.key}`, ...base, good: false, due, ...mine, late: cal.between(due, now), open: true });
  }
  return { cases: out, subjects };
}

/** The calls of these desks in a stretch of time; undefined where none of them names a phone queue the hub can read. */
export async function readCalls(ctx: AppContext, p: Principal, desks: readonly MyDesk[], ways: ReadonlyMap<string, DeskWay>, from: number, to: number, now: number): Promise<CatalogCases | undefined> {
  const s = dayCalls(ctx.config);
  const db = ctx.dbRead;
  const named = new Map((await Promise.all(s ? desks.map(async (d) => phonesOf((await workspaceById(db, d.id))?.settings).map((key) => [key, d.id] as const)) : [])).flat());
  const r = s && named.size ? await readerFor(ctx, p) : undefined;
  if (!s || !r) return undefined;
  const ids = desks.map((d) => d.id);
  const [staff, given, wrote, calls] = await Promise.all([
    staffOf(db, ids),
    callsGiven(db, ids),
    wroteTo(ctx, r, ids, from),
    // Two days more at the start say who had called before.
    between(r, s.call, 'started_at', from - AGAIN_MS, to, {
      filter: [some(...[...named.keys()].map((k) => ({ relation: 'queue', target: `${s.queue}:${k}` })))],
      fields: ['started_at', 'answered_at', 'ended_at', 'talk_seconds', 'outcome', 'caller_number', 'callback', 'returned_at'],
      relations: ['queue', 'rang', 'agents', 'returned_by', ...callerRelations(s)],
    }),
  ]);
  const got = callCases(calls, { s, desks: named, ways, who: whoIs(staff), given, wrote }, now);
  return { ...got, cases: got.cases.filter((c) => c.at >= from), known: new Map() };
}

interface MailFacts {
  readonly relation: string;
  readonly staff: readonly Staff[];
  readonly boxes: ReadonlyMap<string, MyDesk>;
  readonly desks: readonly MyDesk[];
}

interface Came {
  readonly key: string;
  readonly id: string | undefined;
  readonly at: number;
  readonly sender: string;
  readonly subject: string;
  readonly customer: Customer;
  readonly desk: string;
  /** It reached a desk's own address. */
  readonly shared: boolean;
  readonly to: readonly string[];
}

/** The mail customers sent to these desks and to the people of them, the oldest first: pure. */
export function customerMail(things: readonly Thing[], { relation, staff, boxes, desks }: MailFacts): Came[] {
  const who = whoIs(staff);
  return things
    .flatMap((t): Came[] => {
      const [at, sender, customer] = [timeAt(t, 'received_at'), normalAddress(textAt(t, 'sender')), customerRef(refsAt(t, relation)[0])];
      const subject = bareSubject(textAt(t, 'subject') ?? '');
      if (at === undefined || !sender || !customer || who(sender) || boxes.has(sender) || byMachine(sender, subject)) return [];
      const mailboxes = textsAt(t, 'mailboxes').flatMap((a) => normalAddress(a) ?? []);
      const to = [...new Set(mailboxes.flatMap((a) => who(a) ?? []))];
      const box = mailboxes.find((a) => boxes.has(a));
      const desk = box ? boxes.get(box)!.id : desks.find((d) => staff.some((w) => to.includes(w.id) && w.desks.includes(d.id)))?.id;
      return desk ? [{ key: t.key, id: textAt(t, 'message_id'), at, sender, subject: subject || 'No subject', customer, desk, shared: box !== undefined, to }] : [];
    })
    .sort((a, b) => a.at - b.at);
}

/** How long each customer who wrote to somebody's own mailbox waited for a word: pure. What they wrote before anyone answered counts once. */
export function mailBack(came: readonly Came[], sent: readonly Thing[], skip: ReadonlySet<string>, ways: ReadonlyMap<string, DeskWay>, promised: ReadonlyMap<string, number>, who: ReturnType<typeof whoIs>, now: number): Case[] {
  const wrote = new Map<string, { readonly at: number; readonly by?: string }[]>();
  for (const t of sent) {
    const at = timeAt(t, 'received_at');
    const by = who(textAt(t, 'sender'));
    if (at !== undefined) for (const a of textsAt(t, 'outside').flatMap((x) => normalAddress(x) ?? [])) wrote.set(a, [...(wrote.get(a) ?? []), { at, ...(by ? { by } : {}) }]);
  }
  for (const all of wrote.values()) all.sort((a, b) => a.at - b.at);
  const until = new Map<string, number>();
  return came.flatMap((m): Case[] => {
    if (m.shared || skip.has(m.key) || m.at < (until.get(m.sender) ?? 0)) return [];
    const { calendar: cal, rules } = ways.get(m.desk)!;
    const due = cal.after(m.at, promised.get(m.desk) ?? rules.reply.usual);
    const back = wrote.get(m.sender)?.find((x) => x.at > m.at);
    until.set(m.sender, back?.at ?? Infinity);
    if (due === undefined || (!back && due > now)) return [];
    const by = back?.by ?? m.to[0];
    return [{ what: 'mailback', id: `mailback:${m.key}`, of: `mail:${m.key}`, desk: m.desk, at: m.at, good: back !== undefined && back.at <= due, due, ...(by ? { who: by } : {}), ...(back ? { size: cal.between(m.at, back.at), ...(back.at > due ? { late: cal.between(due, back.at) } : {}) } : { late: cal.between(due, now), open: true as const }) }];
  });
}

/** Mail that is a ticket, or that its reader said needs no answer. */
async function settled(db: Db, orgId: string, came: readonly Came[]): Promise<ReadonlySet<string>> {
  const hashed = await Promise.all(came.flatMap((m) => (m.id ? [sha256(m.id).then((hash) => [hash, m.key] as const)] : [])));
  if (!hashed.length) return new Set();
  const rows = await db.query<{ mail: string }>('select mail from item_mails where org_id = $1 and mail = any($2::text[]) union select mail from desk_mail_done where mail = any($2::text[])', [orgId, hashed.map(([h]) => h)]);
  const taken = new Set(rows.map((r) => r.mail));
  return new Set(hashed.flatMap(([h, key]) => (taken.has(h) ? [key] : [])));
}

/** The customer mail of these desks: where each landed since `from`, and how soon what came to somebody's own mailbox was answered since `answered`. Undefined where the hub reads no mail. */
export async function readMail(ctx: AppContext, p: Principal, desks: readonly MyDesk[], ways: ReadonlyMap<string, DeskWay>, from: number, answered: number, to: number, now: number): Promise<CatalogCases | undefined> {
  const s = deskMail(ctx.config);
  const r = s && desks.length ? await readerFor(ctx, p) : undefined;
  if (!s || !r) return undefined;
  const db = ctx.dbRead;
  const [staff, boxes, promised] = await Promise.all([staffOf(db, desks.map((d) => d.id)), boxesOf(ctx, desks), promisedBy(db, desks)]);
  const mailboxes = [...new Set([...staff.flatMap((w) => w.addresses), ...boxes.keys()])];
  if (!mailboxes.length) return undefined;
  const ours = some(...mailboxes.map((a) => ({ field: 'mailboxes', op: 'contains', value: a })));
  const read = (direction: string, since: number, fields: readonly string[], relations: readonly string[], ...more: readonly Filter[]): Promise<readonly Thing[]> => {
    const weeks = Array.from({ length: Math.ceil((to - since) / WEEK_MS) }, (_, i) => since + i * WEEK_MS);
    return Promise.all(weeks.map((w) => between(r, s.mail, 'received_at', w, Math.min(to, w + WEEK_MS), { filter: [{ field: 'direction', op: 'eq', value: direction }, ours, ...more], fields, relations }))).then((x) => x.flat());
  };
  const [inbound, sent] = await Promise.all([
    read('inbound', from, ['message_id', 'received_at', 'sender', 'mailboxes', 'subject'], [s.customer.relation], { relation: s.customer.relation, op: 'exists' }, ...(s.filter ? [s.filter] : [])),
    read('outbound', answered, ['received_at', 'sender', 'outside'], []),
  ]);
  const came = customerMail(inbound, { relation: s.customer.relation, staff, boxes, desks });
  const own = came.filter((m) => m.at >= answered && !m.shared);
  const back = mailBack(own, sent, await settled(db, p.orgId, own), ways, promised, whoIs(staff), now);
  return {
    cases: [...came.map((m): Case => ({ what: 'mail', id: `mail:${m.key}`, of: `mail:${m.key}`, desk: m.desk, at: m.at, good: m.shared, ...(m.to[0] && !m.shared ? { who: m.to[0] } : {}) })), ...back],
    subjects: new Map(came.map((m) => [`mail:${m.key}`, { title: m.subject, customer: m.customer }])),
    known: new Map(came.map((m) => [m.sender, m.customer])),
  };
}
