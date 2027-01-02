/**
 * Everything some desks know of their customers now (VAN-5108, VAN-3224):
 * what is open for each, when somebody last reached them, and how often they
 * called since and nobody answered. Tickets are the hub's own; calls and mail
 * are read from the estate's catalog as the person who looks, and kept nowhere.
 */
import type { AppContext } from '../../context.ts';
import { normalAddress } from '../../auth/address.ts';
import type { Principal } from '../../auth/principal.ts';
import { between, firstName, refsAt, some, textAt, textsAt, type Ref, type Thing } from '../../day/calls/catalog.ts';
import { dayCalls } from '../../day/calls/setting.ts';
import { numberText } from '../../day/phone.ts';
import { callerRelations, customerOf } from '../../day/sources/calls.ts';
import { ownerLabels } from '../../tracking/owner.ts';
import { readerFor } from '../../widgets/panel/orrery.ts';
import { namesFor } from '../../web/people.ts';
import { callsOwed, linesFor } from '../calls.ts';
import { deskMail } from '../mail-setting.ts';
import { boxesOf, mailRows } from '../mail.ts';
import { whoIs } from '../numbers/catalog.ts';
import { ticketsOf } from '../queue.ts';
import { staffOf, type MyDesk } from '../roster.ts';
import type { DeskRow } from '../rows.ts';
import { talkOn } from '../step.ts';
import { customerRef, wroteBack, wroteTo } from './known.ts';
import { addressKey, byNeed, keyOf, LATELY_DAYS, numberKey, type Customer, type CustomerRow, type How } from './shape.ts';
import { customerKinds, customersOf } from './whose.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** The most tickets one look takes. */
const MOST = 1_000;
/** The ways a missed caller was reached without a call back that the catalog timed. */
const REACHED: ReadonlySet<string> = new Set(['called_back', 'emailed', 'caller_returned']);

/** Every ticket of these desks that is open, or that something happened on since a moment. */
export const ticketsSince = (ctx: AppContext, orgId: string, desks: readonly string[], since: number): Promise<readonly { readonly id: string; readonly askerId: string | null; readonly about?: string }[]> =>
  ctx.dbRead
    .query<{ id: string; asker_id: string | null; about: string | null }>(
      `select i.id, i.asker_id, (select l.target from item_links l where l.item_id = i.id and l.rel = 'about' order by l.target limit 1) as about
         from items i join item_kinds k on k.id = i.kind_id
        where i.org_id = $1 and i.workspace_id = any($2::text[]) and k.root = 'request' and (i.class not in ('done', 'parked') or i.updated_at >= $3)
        order by i.updated_at desc limit ${MOST}`,
      [orgId, [...desks], new Date(since)],
    )
    .then((rows) => rows.map((r) => ({ id: r.id, askerId: r.asker_id, ...(r.about ? { about: r.about } : {}) })));

/** What is open on these desks, each with whose customer it is. */
export interface OpenNow {
  readonly rows: readonly (DeskRow & { readonly customer: Customer })[];
  readonly dayHours: number;
  /** How long each has waited for the desk, in its working time and by the clock; none for one that waits on someone else. */
  readonly waited: ReadonlyMap<string, { readonly work: number; readonly clock: number }>;
}

/** Everything open on these desks: tickets, calls nobody returned, and mail nobody answered. */
export async function openNow(ctx: AppContext, p: Principal, desks: readonly MyDesk[], now: number): Promise<OpenNow> {
  const [queue, calls, mails, asked] = await Promise.all([namesFor(ctx.dbRead, p.orgId).then((name) => ticketsOf(ctx, p, desks, now, undefined, name)), callsOwed(ctx, p, desks, now), mailRows(ctx, p, desks, now), ticketsSince(ctx, p.orgId, desks.map((d) => d.id), now)]);
  const whose = await customersOf(ctx, p, asked.filter((t) => queue.tickets.has(t.id)));
  const waited = new Map<string, { readonly work: number; readonly clock: number }>();
  const cal = [...queue.tickets.values()][0]?.way.calendar;
  const rows = [...queue.rows, ...calls, ...mails].flatMap((r) => {
    const t = queue.tickets.get(r.id);
    const w = whose.get(r.id);
    const customer = r.customer ?? (w ? { key: w.key, name: w.name } : undefined);
    if (!customer) return [];
    if (!r.waits) {
      // Since the first word of the customer's that nobody answered, or the last one of the desk, which owes the next.
      const since = t ? (t.step.what === 'first' ? t.created : t.step.what === 'reply' ? t.talk!.theirs!.since : (t.talk?.ours?.at ?? t.created)) : Date.parse(r.since);
      waited.set(r.id, { work: (t?.way.calendar ?? cal)?.between(since, now) ?? now - since, clock: now - since });
    }
    return [{ ...r, customer, ...(w?.contact ? { contact: w.contact } : {}) }];
  });
  return { rows, dayHours: queue.dayHours, waited };
}

/** Whose customer each open ticket of these desks is, by its id, for those the catalog knows. */
export async function ticketsNamed(ctx: AppContext, p: Principal, desks: readonly MyDesk[]): Promise<Readonly<Record<string, Customer>>> {
  if (!desks.length || !customerKinds(ctx).length) return {};
  const whose = await customersOf(ctx, p, await ticketsSince(ctx, p.orgId, desks.map((d) => d.id), Date.now()));
  return Object.fromEntries([...whose].flatMap(([id, { key, name }]) => (keyOf(key)?.is === 'thing' ? [[id, { key, name }] as const] : [])));
}

/** When somebody of the desk reached a customer, and who: by their id, or as the catalog names them. */
export interface Touch {
  readonly at: number;
  readonly how: How;
  readonly id?: string;
  readonly name?: string;
}

/** What the calls and the mail of a stretch of time say of each customer. */
export interface Lately {
  readonly names: ReadonlyMap<string, string>;
  readonly touched: ReadonlyMap<string, Touch>;
  /** When each customer called and nobody answered, or rang them back. */
  readonly missed: ReadonlyMap<string, readonly number[]>;
}

/** Whether somebody reached whoever made a missed call, as the catalog says it. */
export const rungBack = (t: Thing): boolean => textAt(t, 'returned_at') !== undefined || REACHED.has(textAt(t, 'callback') ?? '');

/** What the calls and the mail of these desks since a moment say of each customer. */
async function lately(ctx: AppContext, p: Principal, desks: readonly MyDesk[], from: number, now: number): Promise<Lately> {
  const names = new Map<string, string>();
  const touched = new Map<string, Touch>();
  const missed = new Map<string, number[]>();
  const touch = (c: Customer, t: Touch): void => {
    names.set(c.key, c.name);
    if (t.at > (touched.get(c.key)?.at ?? 0)) touched.set(c.key, t);
  };
  const [s, m] = [dayCalls(ctx.config), deskMail(ctx.config)];
  const r = s || m ? await readerFor(ctx, p) : undefined;
  if (!r) return { names, touched, missed };
  const ids = desks.map((d) => d.id);
  const [staff, boxes, { lines }] = await Promise.all([staffOf(ctx.dbRead, ids), boxesOf(ctx, desks), s ? linesFor(ctx, r, s, desks) : { lines: [] }]);
  const mailboxes = [...new Set([...staff.flatMap((w) => w.addresses), ...boxes.keys()])];
  const [calls, mails, wrote] = await Promise.all([
    s && lines.length ? between(r, s.call, 'started_at', from, now, { filter: [some(...lines.map((l) => ({ relation: 'queue', target: `${s.queue}:${l}` })))], fields: ['started_at', 'outcome', 'caller_number', 'callback', 'returned_at'], relations: ['agents', 'returned_by', ...callerRelations(s)] }) : [],
    m && mailboxes.length ? between(r, m.mail, 'received_at', from, now, { filter: [some(...mailboxes.map((a) => ({ field: 'mailboxes', op: 'contains', value: a })))], fields: ['received_at', 'direction', 'sender', 'outside'], relations: [m.customer.relation] }) : [],
    s && lines.length ? wroteTo(ctx, r, ids, from) : undefined,
  ]);
  const who = whoIs(staff);
  const by = (x: Ref | undefined): Pick<Touch, 'id' | 'name'> => { const id = who(x); const name = firstName(x); return id ? { id } : name ? { name } : {}; };
  for (const t of calls) {
    const at = Date.parse(textAt(t, 'started_at') ?? '');
    const number = textAt(t, 'caller_number');
    const c = customerRef(customerOf(t, s!)) ?? (number ? { key: numberKey(number), name: numberText(number) } : undefined);
    if (!c || !Number.isFinite(at) || textAt(t, 'outcome') === undefined) continue;
    names.set(c.key, c.name);
    if (textAt(t, 'outcome') !== 'unanswered') touch(c, { at, how: 'call', ...by(refsAt(t, 'agents')[0]) });
    else if (rungBack(t)) {
      const back = Date.parse(textAt(t, 'returned_at') ?? '');
      if (Number.isFinite(back) && refsAt(t, 'returned_by').length) touch(c, { at: back, how: 'call', ...by(refsAt(t, 'returned_by')[0]) });
    } else if (!wroteBack(t, s!.contact?.relation, at, wrote)) missed.set(c.key, [...(missed.get(c.key) ?? []), at]);
  }
  const of = new Map<string, Customer>();
  for (const t of mails) {
    const c = customerRef(refsAt(t, m!.customer.relation)[0]);
    if (c) for (const a of textAt(t, 'direction') === 'inbound' ? [textAt(t, 'sender')] : textsAt(t, 'outside')) of.set(normalAddress(a) ?? '', c);
  }
  for (const t of mails) {
    const at = Date.parse(textAt(t, 'received_at') ?? '');
    if (textAt(t, 'direction') !== 'outbound' || !Number.isFinite(at)) continue;
    const id = who(textAt(t, 'sender'));
    for (const c of new Map(textsAt(t, 'outside').flatMap((a) => { const to = normalAddress(a); const x = to ? (of.get(to) ?? { key: addressKey(to), name: to }) : undefined; return x ? [[x.key, x] as const] : []; })).values()) touch(c, { at, how: 'mail', ...(id ? { id } : {}) });
  }
  return { names, touched, missed };
}

/** Who last reached a customer, as the page names them. */
export async function namedTouches(ctx: AppContext, p: Principal, touches: ReadonlyMap<string, Touch>): Promise<ReadonlyMap<string, NonNullable<CustomerRow['last']>>> {
  const [labels, name] = await Promise.all([ownerLabels(ctx.dbRead, [...new Set([...touches.values()].flatMap((t) => t.id ?? []))].map((id) => ({ kind: 'user' as const, id }))), namesFor(ctx.dbRead, p.orgId)]);
  return new Map(
    [...touches].map(([key, t]) => {
      const label = t.id ? labels.get(`user:${t.id}`) : undefined;
      return [key, { who: label ? name(label) : (t.name ?? 'Someone here'), ...(t.id === p.userId ? { me: true as const } : {}), at: new Date(t.at).toISOString(), how: t.how }] as const;
    }),
  );
}

/** How often someone called since they were last reached, when that is more than once. */
export const againSince = (missed: readonly number[] | undefined, touch: Touch | undefined): number | undefined => {
  const n = (missed ?? []).filter((at) => at > (touch?.at ?? 0)).length;
  return n > 1 ? n : undefined;
};

/** Every customer of these desks with something open, or in touch lately, as the list says them. */
export async function deskCustomers(ctx: AppContext, p: Principal, desks: readonly MyDesk[], now = Date.now()): Promise<{ readonly customers: readonly CustomerRow[]; readonly dayHours: number }> {
  const from = now - LATELY_DAYS * DAY_MS;
  const [open, seen, asked] = await Promise.all([openNow(ctx, p, desks, now), lately(ctx, p, desks, from, now), ticketsSince(ctx, p.orgId, desks.map((d) => d.id), from)]);
  const [whose, talks] = await Promise.all([customersOf(ctx, p, asked), talkOn(ctx.dbRead, asked.map((t) => t.id))]);
  const names = new Map(seen.names);
  const touched = new Map(seen.touched);
  for (const t of asked) {
    const c = whose.get(t.id)!;
    const ours = talks.get(t.id)?.ours;
    names.set(c.key, c.name);
    if (ours && ours.at >= from && ours.at > (touched.get(c.key)?.at ?? 0)) touched.set(c.key, { at: ours.at, how: 'ticket', id: ours.by });
  }
  for (const r of open.rows) names.set(r.customer.key, r.customer.name);
  const last = await namedTouches(ctx, p, touched);
  const customers = [...names].flatMap(([key, name]): CustomerRow[] => {
    const rows = open.rows.filter((r) => r.customer.key === key);
    const waits = rows.flatMap((r) => open.waited.get(r.id) ?? []);
    const count = (kind: DeskRow['kind']): number => rows.filter((r) => r.kind === kind).length;
    const [at, again] = [last.get(key), againSince(seen.missed.get(key), touched.get(key))];
    // A number or an address nobody knows is a customer only while it waits.
    if (!rows.length && !again && ['number', 'address'].includes(keyOf(key)?.is ?? '')) return [];
    const wait = waits.length ? Math.max(...waits.map((w) => w.work)) : undefined;
    const closed = wait !== undefined && wait < MINUTE_MS && waits.some((w) => w.clock >= MINUTE_MS);
    return [{ key, name, tickets: count('ticket'), calls: count('call'), mails: count('mail'), ...(wait === undefined ? {} : { wait }), ...(closed ? { closed: true as const } : {}), ...(rows.some((r) => !r.waits && r.owed?.late !== undefined) ? { late: true as const } : {}), ...(at ? { last: at } : {}), ...(again ? { again } : {}) }];
  });
  return { customers: customers.sort(byNeed), dayHours: open.dayHours };
}

