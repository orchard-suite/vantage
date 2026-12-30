/**
 * One call's card (VAN-3157): what the catalog knows of the caller, read
 * as the reader when they open it, and what the reader's own mail and
 * calendar say of them, read live as the reader. Nothing of it is kept:
 * the day keeps only that the call came.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { auditViewRead } from '../../auth/view-as.ts';
import { HttpError } from '../../http.ts';
import { entityPage, readerFor, type Reader } from '../../widgets/panel/orrery.ts';
import type { ProductCall, SourceTools } from '../activity.ts';
import { numberText } from '../phone.ts';
import { withTools } from '../read.ts';
import { customerOf } from '../sources/calls.ts';
import { GRAPH } from '../sources/microsoft.ts';
import { addressOf, utc, type Address } from '../sources/microsoft-mail.ts';
import { every, firstName, numberAt, refsAt, some, textAt, textsAt, thingAt, thingsOf, type Filter, type Thing } from './catalog.ts';
import { dayCalls, type CallFact, type DayCalls } from './setting.ts';

/** How far ahead the next meeting with a customer is looked for. */
const AHEAD_MS = 60 * 86_400_000;
/** How far back an unanswered mail of theirs is looked for. */
const WROTE_MS = 30 * 86_400_000;
/** How far back the calls before this one are read. */
const BEFORE_MS = 60 * 86_400_000;
/** The most of a customer's people a card looks for in mail and meetings. */
const PEOPLE = 15;

export interface CardFact {
  readonly label: string;
  readonly icon: CallFact['icon'];
  readonly bad: boolean;
  /** The thing's own words, such as a ticket's subject. */
  readonly text?: string;
  readonly at?: string;
  /** How many there are, when more than the one shown. */
  readonly n?: number;
  readonly href?: string;
}

export interface CallCard {
  readonly key: string;
  /** The customer, else the number. */
  readonly title: string;
  readonly contact?: string;
  readonly number?: string;
  /** What a customer is called here. */
  readonly noun: string;
  readonly href?: string;
  /** The customer's own page in the catalog. */
  readonly customer?: string;
  readonly facts: readonly CardFact[];
  /** The last time a teammate talked with them, before this call. */
  readonly last?: { readonly at: string; readonly by: string; readonly minutes?: number };
  /** How many calls of the number came before this one, and the newest. */
  readonly before?: { readonly n: number; readonly at: string };
}

/** What the reader's own tools say of the caller; each left out when there is none, or they cannot read it. */
export interface CallMine {
  readonly wrote?: { readonly at: string; readonly title: string; readonly href?: string };
  readonly meets?: { readonly at: string; readonly title: string; readonly href?: string };
}

/** The setting and the catalog as the reader; refused on a hub that reads no calls. */
export async function callReader(ctx: AppContext, p: Principal): Promise<{ readonly s: DayCalls; readonly r: Reader }> {
  const s = dayCalls(ctx.config);
  const r = s ? await readerFor(ctx, p) : undefined;
  if (!s || !r) throw new HttpError(404, 'this hub reads no calls to a queue');
  return { s, r };
}

/** A filter with the customer's key in place of {customer}. */
function filled(v: unknown, customer: string): unknown {
  if (typeof v === 'string') return v.replaceAll('{customer}', customer);
  if (Array.isArray(v)) return v.map((x) => filled(x, customer));
  return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, filled(x, customer)])) : v;
}

async function factOf(r: Reader, f: CallFact, customer: string): Promise<CardFact[]> {
  const got = await thingsOf(r, f.kind, { filter: filled(f.filter, customer) as Filter, fields: [f.title, f.at].filter((x): x is string => !!x), relations: [], limit: 1, ...(f.at ? { sort: `-${f.at}` } : {}) });
  const t = got.things[0];
  if (!t) return [];
  const text = f.title ? (textAt(t, f.title) ?? t.title ?? undefined) : undefined;
  const at = f.at ? textAt(t, f.at) : undefined;
  const href = entityPage(r, f.kind, t.key);
  return [{ label: f.label, icon: f.icon, bad: f.bad, ...(text ? { text } : {}), ...(at ? { at } : {}), ...(got.total > 1 ? { n: got.total } : {}), ...(href ? { href } : {}) }];
}

/** The call's card from the catalog, as the reader sees it. A fact that cannot be read is left out; a call they may not see is not found. */
export async function callCard(ctx: AppContext, p: Principal, key: string): Promise<CallCard> {
  const { s, r } = await callReader(ctx, p);
  const call = await thingAt(r, s.call, key);
  await auditViewRead(ctx.db, p, 'call.read_as');
  const customer = customerOf(call, s);
  const contact = s.contact ? refsAt(call, s.contact.relation)[0] : undefined;
  const number = textAt(call, 'caller_number');
  const at = textAt(call, 'started_at');
  const same: Filter[] = [...(number ? [{ field: 'caller_number', op: 'eq', value: number }] : []), ...(customer ? [{ relation: s.customer.relation, target: `${s.customer.kind}:${customer.key}` }] : [])];
  const queue = refsAt(call, 'queue')[0];
  const quiet = <T>(what: Promise<T>, none: T): Promise<T> =>
    what.catch((err: unknown) => {
      ctx.log.warn('day.call.part_failed', { error: (err as Error).message });
      return none;
    });
  const before: Filter[] = at ? [{ field: 'started_at', op: 'lt', value: at }, { field: 'started_at', op: 'gte', value: new Date(Date.parse(at) - BEFORE_MS).toISOString() }, some(...same)] : [];
  const [team, earlier, mine] = await Promise.all([
    queue && s.facts.some((f) => f.teams) ? quiet(thingAt(r, s.queue, queue.key).then((q) => refsAt(q, 'team')[0]?.key), undefined) : undefined,
    at && same.length ? quiet(thingsOf(r, s.call, { filter: every(...before), fields: ['started_at', 'talk_seconds', 'outcome', 'caller_number'], relations: ['agents'], sort: '-started_at', limit: 100 }).then((g) => g.things), []) : [],
    at && same.length ? quiet(thingsOf(r, s.call, { filter: every(...before, { relation: 'agents', target: '@me' }), fields: [], relations: [], sort: '-started_at', limit: 100 }).then((g) => new Set(g.things.map((t) => t.key))), new Set<string>()) : new Set<string>(),
  ]);
  const facts = customer ? (await Promise.all(s.facts.filter((f) => !f.teams || (team && f.teams.includes(team))).map((f) => quiet(factOf(r, f, customer.key), [])))).flat() : [];
  const talked = earlier.find((t) => textAt(t, 'outcome') === 'answered' && refsAt(t, 'agents').length);
  const seconds = talked && numberAt(talked, 'talk_seconds');
  const calls = earlier.filter((t) => textAt(t, 'caller_number') === number);
  const href = entityPage(r, s.call, key);
  const own = customer ? entityPage(r, s.customer.kind, customer.key) : undefined;
  return {
    key,
    title: customer?.title ?? (number ? numberText(number) : 'A colleague'),
    ...(contact?.title ? { contact: contact.title } : {}),
    ...(number ? { number } : {}),
    noun: s.customer.noun,
    ...(href ? { href } : {}),
    ...(own ? { customer: own } : {}),
    facts,
    ...(talked ? { last: { at: textAt(talked, 'started_at')!, by: mine.has(talked.key) ? 'You' : (firstName(refsAt(talked, 'agents')[0]) ?? 'A teammate'), ...(seconds ? { minutes: Math.max(1, Math.round(seconds / 60)) } : {}) } } : {}),
    ...(number && calls[0] ? { before: { n: calls.length, at: textAt(calls[0], 'started_at')! } } : {}),
  };
}

interface Mail {
  readonly subject?: string;
  readonly from?: Address;
  readonly receivedDateTime?: string;
  readonly conversationId?: string;
  readonly webLink?: string;
}
interface Event {
  readonly subject?: string;
  readonly start?: { readonly dateTime: string };
  readonly isCancelled?: boolean;
  readonly webLink?: string;
  readonly attendees?: readonly Address[];
}
const valuesOf = <T>(body: unknown): readonly T[] => (body as { value?: readonly T[] } | undefined)?.value ?? [];
const quoted = (v: string): string => v.replaceAll("'", "''");

/** The newest mail these people wrote the reader that the reader has not answered since. */
async function wroteOf(call: ProductCall, people: readonly string[], now: number): Promise<Pick<CallMine, 'wrote'>> {
  const since = new Date(now - WROTE_MS).toISOString();
  const got = await call('/v1.0/me/messages', { $filter: `receivedDateTime ge ${since} and (${people.map((a) => `from/emailAddress/address eq '${quoted(a)}'`).join(' or ')})`, $select: 'subject,receivedDateTime,conversationId,webLink', $orderby: 'receivedDateTime desc', $top: '1' });
  const m = got.status < 300 ? valuesOf<Mail>(got.body)[0] : undefined;
  if (!m?.receivedDateTime || !m.conversationId) return {};
  const sent = await call('/v1.0/me/mailFolders/sentitems/messages', { $filter: `conversationId eq '${quoted(m.conversationId)}' and sentDateTime ge ${m.receivedDateTime}`, $select: 'id', $top: '1' });
  if (sent.status >= 300 || valuesOf(sent.body).length) return {};
  return { wrote: { at: utc(m.receivedDateTime), title: m.subject ?? '', ...(m.webLink ? { href: m.webLink } : {}) } };
}

/** The reader's next meeting with any of these people. The calendar also answers with one already on, which is not next. */
async function meetsOf(call: ProductCall, people: readonly string[], now: number): Promise<Pick<CallMine, 'meets'>> {
  const got = await call('/v1.0/me/calendarView', { startDateTime: new Date(now).toISOString(), endDateTime: new Date(now + AHEAD_MS).toISOString(), $select: 'subject,start,isCancelled,attendees,webLink', $orderby: 'start/dateTime', $top: '200' });
  const e = got.status < 300 ? valuesOf<Event>(got.body).find((x) => !x.isCancelled && x.start && Date.parse(utc(x.start.dateTime)) >= now && x.attendees?.some((a) => people.includes(addressOf(a)))) : undefined;
  return e ? { meets: { at: utc(e.start!.dateTime), title: e.subject ?? '', ...(e.webLink ? { href: e.webLink } : {}) } } : {};
}

/** The addresses of a customer's people. */
async function peopleOf(r: Reader, s: DayCalls, customer: string): Promise<readonly string[]> {
  if (!s.contact) return [];
  const got = await thingsOf(r, s.contact.kind, { filter: { relation: s.contact.customer, target: `${s.customer.kind}:${customer}` }, fields: ['emails'], relations: [], limit: PEOPLE });
  return [...new Set(got.things.flatMap((t) => textsAt(t, 'emails')).map((a) => a.toLowerCase()))].slice(0, PEOPLE);
}

/** What the reader's own mail and calendar say of the caller, read live as them: a mail of theirs not answered yet, and the next meeting with them. */
export async function callMine(ctx: AppContext, p: Principal, key: string): Promise<CallMine> {
  const { s, r } = await callReader(ctx, p);
  const call: Thing = await thingAt(r, s.call, key);
  const customer = customerOf(call, s);
  const people = customer ? await peopleOf(r, s, customer.key) : [];
  if (!people.length) return {};
  return withTools(ctx, p, async (tools) => {
    const mine: SourceTools = tools('call');
    const graph = mine.gap ? undefined : mine.reads(GRAPH);
    if (!graph) return {};
    const now = Date.now();
    const part = <T extends object>(what: Promise<T>): Promise<T | Record<string, never>> =>
      what.catch((err: unknown) => {
        ctx.log.info('day.call.unread', { error: (err as Error).message });
        return {};
      });
    const parts = await Promise.all([part(wroteOf(graph, people, now)), part(meetsOf(graph, people, now))]);
    await auditViewRead(ctx.db, p, 'call.read_as');
    return Object.assign({}, ...parts) as CallMine;
  });
}
