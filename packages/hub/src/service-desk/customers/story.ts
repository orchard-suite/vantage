/**
 * One customer as some desks know them (VAN-5108): what is open now, then
 * their calls, their mail, and their tickets in the order they came, the
 * newest first. Tickets are the hub's own; calls and mail are read from the
 * estate's catalog as the person who looks, and kept nowhere.
 */
import type { AppContext } from '../../context.ts';
import { normalAddress } from '../../auth/address.ts';
import type { Principal } from '../../auth/principal.ts';
import { sha256 } from '../../crypto.ts';
import { between, firstName, numberAt, refsAt, some, textAt, textsAt, thingAt, thingsOf, type Filter, type Ref, type Thing } from '../../day/calls/catalog.ts';
import { dayCalls, type DayCalls } from '../../day/calls/setting.ts';
import { numberText } from '../../day/phone.ts';
import { callerRelations, customerOf } from '../../day/sources/calls.ts';
import { aboutThing } from '../../tracking/thing-ref.ts';
import { isOwner, ownerKey, ownerLabels } from '../../tracking/owner.ts';
import { bareSubject } from '../../tracking/mail-thread.ts';
import { asThey, readerFor, type Reader } from '../../widgets/panel/orrery.ts';
import { itemHref } from '../../web/item-href.ts';
import { namesFor } from '../../web/people.ts';
import { deskMail, fromCustomers, type DeskMailSetting } from '../mail-setting.ts';
import { boxesOf } from '../mail.ts';
import { whoIs } from '../numbers/catalog.ts';
import { listed } from '../playbook/words.ts';
import { staffOf, type MyDesk } from '../roster.ts';
import { byOwed, whenSaid } from '../rows.ts';
import { talkOn } from '../step.ts';
import { LONGEST_CALL_MS } from '../team-calls.ts';
import { againSince, namedTouches, openNow, rungBack, type Touch } from './book.ts';
import { addressesOf, usersAt, wroteBack, wroteTo } from './known.ts';
import { keyOf, type CustomerStory, type Moment, type TicketCustomer } from './shape.ts';
import { customersOf } from './whose.ts';

const DAY_MS = 86_400_000;
/** How far back a customer's calls and mail are read, and the most tickets one look takes. */
const DAYS = 90;
const TICKETS = 200;
const NONE = { things: [], total: 0 };

interface Asked {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly slug: string;
  readonly asker_id: string | null;
  readonly owner_kind: 'user' | 'team' | null;
  readonly owner_id: string | null;
  readonly class: string;
  readonly about: string | null;
  readonly created_at: Date;
  /** When it was closed, and by whom. */
  readonly closed_at: Date | null;
  readonly closed_by: string | null;
}

/** The tickets of these desks about a thing, or asked by these people, the newest first. */
const ticketsAbout = (ctx: AppContext, orgId: string, desks: readonly string[], about: string | null, users: readonly string[]): Promise<readonly Asked[]> =>
  ctx.dbRead.query<Asked>(
    `select i.id, i.key, i.title, w.slug, i.asker_id, i.owner_kind, i.owner_id, i.class, i.created_at, m.at as closed_at, m.actor_id as closed_by,
            (select l.target from item_links l where l.item_id = i.id and l.rel = 'about' order by l.target limit 1) as about
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
       left join lateral (select e.at, e.actor_id from item_events e where e.item_id = i.id and e.type = 'moved' and i.class in ('done', 'parked') order by e.position desc limit 1) m on true
      where i.org_id = $1 and i.workspace_id = any($2::text[]) and k.root = 'request'
        and (i.asker_id = any($3::text[]) or exists (select 1 from item_links l where l.item_id = i.id and l.rel = 'about' and l.target = $4))
      order by i.created_at desc limit ${TICKETS}`,
    [orgId, [...desks], [...users], about],
  );

/** What the catalog holds between one customer and the desk. */
interface Held {
  readonly name: string;
  readonly calls: readonly Thing[];
  readonly mails: readonly Thing[];
  /** Every address the customer writes from. */
  readonly addresses: readonly string[];
  /** The first name of whoever writes from an address, as the catalog says it. */
  readonly names: ReadonlyMap<string, string>;
}

const at = (t: Thing, field: string): number => Date.parse(textAt(t, field) ?? '');

/** Mail that is a ticket already: the ticket says it. */
async function ticketed(ctx: AppContext, orgId: string, mails: readonly Thing[]): Promise<ReadonlySet<string>> {
  const hashed = await Promise.all(mails.flatMap((t) => { const id = textAt(t, 'message_id'); return id ? [sha256(id).then((h) => [h, t.key] as const)] : []; }));
  const held = hashed.length ? await ctx.dbRead.query<{ mail: string }>('select mail from item_mails where org_id = $1 and mail = any($2::text[])', [orgId, hashed.map(([h]) => h)]) : [];
  const taken = new Set(held.map((h) => h.mail));
  return new Set(hashed.flatMap(([h, key]) => (taken.has(h) ? [key] : [])));
}

/** The mail one way between someone and these mailboxes since a moment. */
const mailIn = (r: Reader, m: DeskMailSetting, mailboxes: readonly string[], from: number, now: number, direction: 'inbound' | 'outbound', ...more: readonly Filter[]): Promise<readonly Thing[]> =>
  between(r, m.mail, 'received_at', from, now, { filter: [{ field: 'direction', op: 'eq', value: direction }, some(...mailboxes.map((a) => ({ field: 'mailboxes', op: 'contains', value: a }))), ...more], fields: ['message_id', 'received_at', 'direction', 'sender', 'outside', 'mailboxes', 'subject'], relations: [m.customer.relation, ...(m.contact ? [m.contact] : [])] });

const sentTo = (addresses: readonly string[]): Filter => some(...addresses.slice(0, ASKED).map((a) => ({ field: 'outside', op: 'contains', value: a })));

/** The mail between these desks and someone the catalog cannot name, by the addresses they write from. */
async function mailWith(ctx: AppContext, r: Reader | undefined, addresses: readonly string[], mailboxes: readonly string[], from: number, now: number): Promise<readonly Thing[]> {
  const m = deskMail(ctx.config);
  if (!r || !m?.unnamed || !addresses.length || !mailboxes.length) return [];
  return (await Promise.all([mailIn(r, m, mailboxes, from, now, 'inbound', some(...addresses.slice(0, ASKED).map((a) => ({ field: 'sender', op: 'eq', value: a }))), fromCustomers(m)), mailIn(r, m, mailboxes, from, now, 'outbound', sentTo(addresses))])).flat();
}

/** What the catalog says of a customer since a moment: their name, their calls, and the mail between them and these desks. */
async function heldOf(ctx: AppContext, r: Reader, thing: { readonly kind: string; readonly key: string }, mailboxes: readonly string[], from: number, now: number): Promise<Held> {
  const [s, m] = [dayCalls(ctx.config), deskMail(ctx.config)];
  const target = `${thing.kind}:${thing.key}`;
  const to = (relation: string): Filter => ({ relation, target });
  const called = s?.customer.kind === thing.kind ? s : undefined;
  const mailed = m?.customer.kind === thing.kind && mailboxes.length ? m : undefined;
  const [it, people, calls, came] = await Promise.all([
    thingAt(r, thing.kind, thing.key),
    called?.contact ? asThey(() => thingsOf(r, called.contact!.kind, { filter: to(called.contact!.customer), fields: ['emails'], relations: [] }), NONE) : NONE,
    called ? callsTo(r, called, some(to(called.customer.relation), ...(called.customer.said ? [to(called.customer.said)] : [])), from, now) : [],
    mailed ? mailIn(r, mailed, mailboxes, from, now, 'inbound', to(mailed.customer.relation), ...(mailed.filter ? [mailed.filter] : [])) : [],
  ]);
  const addresses = [...new Set([...people.things.flatMap((t) => textsAt(t, 'emails')), ...came.flatMap((t) => textAt(t, 'sender') ?? [])].flatMap((a) => normalAddress(a) ?? []))];
  const sent = mailed && addresses.length ? await mailIn(r, mailed, mailboxes, from, now, 'outbound', sentTo(addresses)) : [];
  const names = new Map(people.things.flatMap((t) => textsAt(t, 'emails').flatMap((a) => { const n = firstName({ blueprint: t.blueprint, key: t.key, title: t.title }); const mail = normalAddress(a); return n && mail ? [[mail, n] as const] : []; })));
  // A customer a person said wins over the one the catalog worked out.
  return { name: it.title ?? it.key, calls: called ? calls.filter((t) => { const c = customerOf(t, called); return c?.blueprint === thing.kind && c.key === thing.key; }) : [], mails: [...came, ...sent], addresses, names };
}

/** The most addresses of one customer a question to the catalog names. */
const ASKED = 50;

const callsTo = (r: Reader, s: DayCalls, whose: Filter, from: number, now: number): Promise<readonly Thing[]> =>
  between(r, s.call, 'started_at', from, now, { filter: [whose], fields: ['started_at', 'ended_at', 'outcome', 'caller_number', 'callback', 'returned_at', 'talk_seconds', 'voicemail', 'voicemail_seconds'], relations: ['agents', 'rang', 'returned_by', ...callerRelations(s)] });

/** A length of talk in words. */
const talkText = (seconds: number): string => (seconds < 60 ? `${Math.round(seconds)} seconds` : Math.round(seconds / 60) === 1 ? '1 minute' : `${Math.round(seconds / 60)} minutes`);

/** One customer as these desks know them; undefined when the key names nobody they may see. */
export async function customerStory(ctx: AppContext, p: Principal, desks: readonly MyDesk[], key: string, now = Date.now()): Promise<CustomerStory | undefined> {
  const k = keyOf(key);
  if (!k || !desks.length) return undefined;
  const ids = desks.map((d) => d.id);
  const from = now - DAYS * DAY_MS;
  const s = dayCalls(ctx.config);
  const r = s || deskMail(ctx.config) ? await readerFor(ctx, p) : undefined;
  if (k.is !== 'person' && !r) return undefined;
  const [open, staff, boxes] = await Promise.all([openNow(ctx, p, desks, now), staffOf(ctx.dbRead, ids), boxesOf(ctx, desks)]);
  const mailboxes = [...new Set([...staff.flatMap((w) => w.addresses), ...boxes.keys()])];
  const addresses = k.is === 'address' ? [k.id] : k.is === 'person' ? (await addressesOf(ctx, [k.id])).map((a) => a.address) : [];
  const held: Held =
    k.is === 'thing' ? await heldOf(ctx, r!, k, mailboxes, from, now) : { name: k.is === 'number' ? numberText(k.id) : k.is === 'address' ? k.id : '', calls: k.is === 'number' && s ? (await callsTo(r!, s, { field: 'caller_number', op: 'eq', value: k.id }, from, now)).filter((t) => !customerOf(t, s)) : [], mails: await mailWith(ctx, r, addresses, mailboxes, from, now), addresses, names: new Map() };
  const users = k.is === 'person' ? [k.id] : [...new Set((await usersAt(ctx, p.orgId, held.addresses)).map((u) => u.id))];
  const found = users.length || k.is === 'thing' ? await ticketsAbout(ctx, p.orgId, ids, k.is === 'thing' ? aboutThing(k) : null, users) : [];
  const [whose, wrote, done] = await Promise.all([k.is === 'thing' ? customersOf(ctx, p, found.map((t) => ({ id: t.id, askerId: t.asker_id, ...(t.about ? { about: t.about } : {}) })), { byAddress: new Map(), byKey: new Map([[key, { key, name: held.name }]]) }) : undefined, held.calls.length ? wroteTo(ctx, r!, ids, from) : undefined, ticketed(ctx, p.orgId, held.mails)]);
  const tickets = found.filter((t) => !whose || whose.get(t.id)?.key === key);
  if (k.is !== 'thing' && !tickets.length && !held.calls.length && !held.mails.length) return undefined;
  const people = [...new Set([...tickets.flatMap((t) => [t.asker_id, t.closed_by, t.owner_kind === 'user' ? t.owner_id : null]), ...staff.map((w) => w.id), ...[...(wrote?.values() ?? [])].flat().map((w) => w.by)].filter((id) => id !== null))];
  const teams = [...new Set(tickets.flatMap((t) => (t.owner_kind === 'team' && t.owner_id ? [t.owner_id] : [])))];
  const [labels, name, talks] = await Promise.all([ownerLabels(ctx.dbRead, [...people.map((id) => ({ kind: 'user' as const, id })), ...teams.map((id) => ({ kind: 'team' as const, id }))]), namesFor(ctx.dbRead, p.orgId), talkOn(ctx.dbRead, tickets.map((t) => t.id))]);
  const whoever = (id: string | null | undefined, none: string): string => (id && id === p.userId ? 'You' : id && labels.get(`user:${id}`) ? name(labels.get(`user:${id}`)!).split(' ')[0]! : none);
  const is = whoIs(staff);
  const ours = (x: Ref | undefined, none: string): string => whoever(is(x), firstName(x) ?? none);

  const touches: Touch[] = [];
  const missed: number[] = [];
  const touch = (when: number, how: Touch['how'], x: Ref | undefined, id = is(x)): void => void touches.push({ at: when, how, ...(id ? { id } : firstName(x) ? { name: firstName(x)! } : {}) });
  const callMoment = (t: Thing): Moment[] => {
    const began = at(t, 'started_at');
    if (!Number.isFinite(began) || textAt(t, 'outcome') === undefined) return [];
    const by = firstName(refsAt(t, s!.contact?.relation)[0]) ?? 'They';
    const base = { id: `call:${t.key}`, kind: 'call' as const, at: new Date(began).toISOString() };
    if (textAt(t, 'outcome') !== 'unanswered') {
      const agent = refsAt(t, 'agents')[0];
      const seconds = numberAt(t, 'talk_seconds');
      touch(began, 'call', agent);
      return [{ ...base, title: `${by} called`, says: textAt(t, 'ended_at') === undefined && now - began < LONGEST_CALL_MS ? `${ours(agent, 'Someone')} ${is(agent) === p.userId ? 'are' : 'is'} on it now.` : `${ours(agent, 'Someone')} took it${seconds ? `, and they talked for ${talkText(seconds)}` : ''}.` }];
    }
    const [rung, word] = [at(t, 'returned_at'), wroteBack(t, s!.contact?.relation, began, wrote)];
    const back = refsAt(t, 'returned_by')[0];
    const left = textAt(t, 'voicemail') === 'left';
    const rang = refsAt(t, 'rang').length ? 'It rang, and nobody could pick up.' : 'It rang nobody.';
    const then = ((): string | undefined => {
      if (word && !(rung < word.at)) return `${whoever(word.by, 'We')} answered on their ticket ${whenSaid(word.at, now)}.`;
      if (Number.isFinite(rung) && back) { touch(rung, 'call', back); return `${ours(back, 'Someone')} called back ${whenSaid(rung, now)}.`; }
      if (textAt(t, 'callback') === 'caller_returned') return 'They called again, and someone answered.';
      if (textAt(t, 'callback') === 'emailed') return 'Someone answered by mail.';
      return rungBack(t) ? 'Someone called back.' : undefined;
    })();
    if (!then) missed.push(began);
    const seconds = left ? numberAt(t, 'voicemail_seconds') : undefined;
    return [{ ...base, title: left ? `${by} left a voicemail${seconds ? ` of ${talkText(seconds)}` : ''}` : `${by} called, and nobody answered`, says: `${rang} ${then ?? 'Nobody has called back.'}`, ...(then ? {} : { bad: true as const }) }];
  };
  const namedAt = (address: string | undefined): string | undefined => address && (held.names.get(normalAddress(address) ?? '') ?? address);
  const mailMoment = (t: Thing): Moment[] => {
    const when = at(t, 'received_at');
    if (!Number.isFinite(when) || done.has(t.key)) return [];
    const base = { id: `mail:${t.key}`, kind: 'mail' as const, at: new Date(when).toISOString(), title: bareSubject(textAt(t, 'subject') ?? '') || 'No subject' };
    const person = firstName(refsAt(t, deskMail(ctx.config)?.contact)[0]);
    if (textAt(t, 'direction') === 'outbound') {
      const id = is(textAt(t, 'sender'));
      touch(when, 'mail', undefined, id);
      return [{ ...base, says: `${whoever(id, 'The desk')} wrote to ${person ?? namedAt(textsAt(t, 'outside')[0]) ?? 'them'}.` }];
    }
    const to = [...new Set(textsAt(t, 'mailboxes').flatMap((a) => is(a) ?? []))].map((id) => whoever(id, 'someone').replace(/^You$/, 'you'));
    return [{ ...base, says: `${person ?? namedAt(textAt(t, 'sender')) ?? 'Someone'} wrote to ${to.length ? listed(to) : 'the desk'}.` }];
  };
  const ticketMoment = (t: Asked): Moment => {
    const [asker, talk] = [whoever(t.asker_id, 'Someone'), talks.get(t.id)?.ours];
    if (talk) touch(talk.at, 'ticket', undefined, talk.by);
    const owner = t.owner_kind && t.owner_id ? (isOwner({ kind: t.owner_kind, id: t.owner_id }, p) && t.owner_kind === 'user' ? 'You have it' : `${t.owner_kind === 'user' ? whoever(t.owner_id, 'Someone') : (labels.get(ownerKey({ kind: t.owner_kind, id: t.owner_id })) ?? 'A team')} has it`) : 'Nobody has it';
    const ended = t.closed_at ? whenSaid(+t.closed_at, now) : '';
    const closer = t.closed_by ? whoever(t.closed_by, '') : '';
    const stands = t.class === 'done' ? (closer ? `${closer} solved it ${ended}` : `It was solved ${ended}`) : t.class === 'parked' ? `It was closed ${ended}` : `${owner}, and it is open`;
    return { id: t.id, kind: 'ticket', at: t.created_at.toISOString(), title: t.title, href: itemHref(t.slug, t.key), says: `${asker} asked. ${stands.trim()}.` };
  };
  const past = [...held.calls.flatMap(callMoment), ...held.mails.flatMap(mailMoment), ...tickets.map(ticketMoment)].sort((a, b) => b.at.localeCompare(a.at));
  const latest = touches.sort((a, b) => b.at - a.at)[0];
  const last = latest ? (await namedTouches(ctx, p, new Map([[key, latest]]))).get(key) : undefined;
  const again = againSince(missed, latest);
  const label = k.is === 'person' ? labels.get(`user:${k.id}`) : undefined;
  return { key, name: label ? name(label) : held.name || 'Someone', open: open.rows.filter((x) => x.customer.key === key).sort(byOwed(now)), past, ...(last ? { last } : {}), ...(again ? { again } : {}), days: DAYS, dayHours: open.dayHours };
}

/** Whose customer one open ticket of these desks is, and what else that customer has open; undefined when the catalog does not know them. */
export async function ticketCustomer(ctx: AppContext, p: Principal, desks: readonly MyDesk[], ticket: string, now = Date.now()): Promise<TicketCustomer | undefined> {
  const open = await openNow(ctx, p, desks, now);
  const own = open.rows.find((r) => r.id === ticket || r.key === ticket);
  if (!own || keyOf(own.customer.key)?.is !== 'thing') return undefined;
  const others = open.rows.filter((r) => r.customer.key === own.customer.key && r.id !== own.id).sort(byOwed(now));
  const call = own.contact ? others.filter((r) => r.kind === 'call' && r.contact === own.contact).sort((a, b) => b.since.localeCompare(a.since))[0] : undefined;
  return { ...own.customer, open: others.filter((r) => r !== call), ...(call?.number ? { called: { at: call.since, number: call.number } } : {}) };
}
