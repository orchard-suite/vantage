/**
 * Customer mail that waits for a word (VAN-3224), read from the estate's
 * catalog as the person who looks, so it says what they may see: who wrote,
 * when, and the subject, never the words. It waits with whoever's mailbox it
 * came to, until anyone on the desk writes back to that customer, it becomes
 * a ticket, or its reader says it needs no answer. Mail that reached the
 * desk's own address alone, and that no ticket took, is the whole desk's. Who
 * wrote stands by their address when the catalog cannot say whose they are.
 */
import type { Lane } from '@vantage/model';
import type { AppContext } from '../context.ts';
import { normalAddress } from '../auth/address.ts';
import type { Principal } from '../auth/principal.ts';
import { sha256 } from '../crypto.ts';
import type { Db } from '../db/db.ts';
import { between, refsAt, some, textAt, textsAt, type Filter, type Ref, type Thing } from '../day/calls/catalog.ts';
import { byMachine } from '../day/sources/microsoft-mail.ts';
import { readerFor } from '../widgets/panel/orrery.ts';
import { spaceLanes } from '../tracking/lanes.ts';
import { mailOf } from '../tracking/space-mail.ts';
import { ownerLabels } from '../tracking/owner.ts';
import { bareSubject } from '../tracking/mail-thread.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { customerRef, knownAt, usersAt } from './customers/known.ts';
import { addressKey, personKey, type Customer } from './customers/shape.ts';
import { deskMail, fromCustomers } from './mail-setting.ts';
import { waysOf } from './playbook/answers.ts';
import { staffOf, type MyDesk, type Staff } from './roster.ts';
import { byOwed, type DeskRow } from './rows.ts';

/** How long a mail nobody answers stands on the desk. */
export const MAIL_OWED_MS = 10 * 86_400_000;

const FIELDS = ['message_id', 'received_at', 'direction', 'sender', 'outside', 'mailboxes', 'subject'] as const;

/** One customer's mail that waits, with what they wrote after it and nobody answered either. */
export interface WaitingMail {
  /** The first of them, by the catalog's key. */
  readonly key: string;
  /** Each one's Message-ID, the first first. */
  readonly ids: readonly string[];
  readonly at: number;
  readonly sender: string;
  readonly subject: string;
  /** Whose mail it is; none when the catalog cannot say. */
  readonly customer?: Customer;
  readonly contact?: Pick<Ref, 'key' | 'title'>;
  /** The people of the desk it came to; none when it reached the desk's own address alone. */
  readonly to: readonly string[];
  /** The mailbox its words are read from when it is nobody's own. */
  readonly box?: string;
  readonly desk: MyDesk;
}

const addressesAt = (t: Thing, field: string): string[] => textsAt(t, field).flatMap((a) => normalAddress(a) ?? []);

/** The customer mail of these that nobody of the desk wrote back to since, each by itself, the oldest first: pure. */
export function unanswered(things: readonly Thing[], s: { readonly customer: { readonly relation: string }; readonly contact?: string | undefined }, staff: readonly Staff[], boxes: ReadonlyMap<string, MyDesk>, desks: readonly MyDesk[]): WaitingMail[] {
  const byAddress = new Map<string, Staff>(staff.flatMap((w) => w.addresses.map((a) => [a, w] as const)));
  const wrote = new Map<string, number>();
  for (const t of things) {
    if (textAt(t, 'direction') !== 'outbound') continue;
    const at = Date.parse(textAt(t, 'received_at') ?? '');
    for (const a of addressesAt(t, 'outside')) wrote.set(a, Math.max(wrote.get(a) ?? 0, at));
  }
  return things
    .flatMap((t): WaitingMail[] => {
      const [at, sender, id, customer] = [Date.parse(textAt(t, 'received_at') ?? ''), normalAddress(textAt(t, 'sender')), textAt(t, 'message_id'), customerRef(refsAt(t, s.customer.relation)[0])];
      const subject = bareSubject(textAt(t, 'subject') ?? '');
      if (textAt(t, 'direction') !== 'inbound' || !Number.isFinite(at) || !sender || !id || byMachine(sender, subject)) return [];
      if (byAddress.has(sender) || boxes.has(sender) || (wrote.get(sender) ?? 0) > at) return [];
      const mailboxes = addressesAt(t, 'mailboxes');
      const to = [...new Set(mailboxes.flatMap((a) => byAddress.get(a) ?? []))];
      const box = mailboxes.find((a) => boxes.has(a));
      const desk = box ? boxes.get(box) : desks.find((d) => to.some((w) => w.desks.includes(d.id)));
      if (!desk) return [];
      const contact = refsAt(t, s.contact)[0];
      return [{ key: t.key, ids: [id], at, sender, subject: subject || 'No subject', ...(customer ? { customer } : {}), ...(contact ? { contact } : {}), to: to.map((w) => w.id), ...(box ? { box } : {}), desk }];
    })
    .sort((a, b) => a.at - b.at);
}

/** One row for what a customer wrote about one thing, from the first of it that still waits: pure. */
function joined(mails: readonly WaitingMail[]): WaitingMail[] {
  const one = new Map<string, WaitingMail>();
  for (const m of mails) {
    const about = `${m.sender}\n${m.subject.toLowerCase()}`;
    const had = one.get(about);
    one.set(about, had ? { ...m, ...had, ids: [...had.ids, ...m.ids], to: [...new Set([...had.to, ...m.to])] } : m);
  }
  return [...one.values()];
}

/** What is a ticket already, and whose reader said no answer is needed, taken out. */
async function still(db: Db, orgId: string, mails: readonly WaitingMail[]): Promise<WaitingMail[]> {
  if (!mails.length) return [];
  const hashed = await Promise.all(mails.map(async (m) => ({ m, hash: await sha256(m.ids[0]!) })));
  const all = hashed.map((x) => x.hash);
  const [held, done] = await Promise.all([
    db.query<{ mail: string }>('select mail from item_mails where org_id = $1 and mail = any($2::text[])', [orgId, all]),
    db.query<{ mail: string; user_id: string }>('select mail, user_id from desk_mail_done where mail = any($1::text[])', [all]),
  ]);
  const taken = new Set(held.map((r) => r.mail));
  return hashed.flatMap(({ m, hash }) => {
    const said = done.filter((d) => d.mail === hash).map((d) => d.user_id);
    const to = m.to.filter((u) => !said.includes(u));
    // One that came to nobody's own mailbox is the whole desk's, so anyone's word clears it.
    return taken.has(hash) || (said.length && !to.length) ? [] : [{ ...m, to }];
  });
}

/** The address each of these desks takes requests by mail at. */
export async function boxesOf(ctx: AppContext, desks: readonly MyDesk[]): Promise<Map<string, MyDesk>> {
  const out = new Map<string, MyDesk>();
  for (const d of desks) {
    const mail = mailOf(ctx, (await workspaceById(ctx.dbRead, d.id))?.settings);
    if (mail) out.set(mail, d);
  }
  return out;
}

/** The customer mail these desks owe a word, the oldest first; none where the estate keeps no mail in its catalog. */
export async function mailOwed(ctx: AppContext, p: Principal, desks: readonly MyDesk[], now = Date.now()): Promise<WaitingMail[]> {
  const s = deskMail(ctx.config);
  const r = s && desks.length ? await readerFor(ctx, p) : undefined;
  if (!s || !r) return [];
  const [staff, boxes] = await Promise.all([staffOf(ctx.dbRead, desks.map((d) => d.id)), boxesOf(ctx, desks)]);
  const mailboxes = [...new Set([...staff.flatMap((w) => w.addresses), ...boxes.keys()])];
  if (!mailboxes.length) return [];
  const ours = some(...mailboxes.map((a) => ({ field: 'mailboxes', op: 'contains', value: a })));
  const read = (direction: string, ...more: readonly Filter[]): Promise<readonly Thing[]> =>
    between(r, s.mail, 'received_at', now - MAIL_OWED_MS, now + 1, { filter: [{ field: 'direction', op: 'eq', value: direction }, ours, ...more], fields: FIELDS, relations: [s.customer.relation, ...(s.contact ? [s.contact] : [])] });
  const [came, sent] = await Promise.all([read('inbound', fromCustomers(s)), read('outbound')]);
  const mails = joined(await still(ctx.dbRead, p.orgId, unanswered([...came, ...sent], s, staff, boxes, desks)));
  const known = await knownAt(ctx, r, mails.flatMap((m) => (m.customer ? [] : [m.sender])));
  return mails.map((m): WaitingMail => {
    const as = m.customer ? undefined : known.get(m.sender);
    return as ? { ...m, ...(as.customer ? { customer: as.customer } : {}), ...(as.contact && !m.contact ? { contact: { key: as.contact } } : {}) } : m;
  });
}

/** The group a desk's customers are in. */
const customersLane = (lanes: readonly Lane[]): Lane | undefined => lanes.find((l) => l.catalog) ?? lanes.at(-1);

/** The first answer each desk promises a customer: that of the first group a list in the catalog holds, else of the last, as for anyone no other holds; none where it promises no time. */
export async function promisedBy(db: Db, desks: readonly MyDesk[]): Promise<Map<string, number>> {
  const all = await Promise.all(desks.map(async (d) => [d.id, customersLane(spaceLanes(await workspaceById(db, d.id)))?.targets?.answer] as const));
  return new Map(all.flatMap(([id, hours]) => (hours === undefined ? [] : [[id, hours * 3_600_000] as const])));
}

/** Who wrote, as a sentence names them: Dee at Ember, or the address itself when nobody knows whose it is. */
export const fromWhom = (m: Pick<WaitingMail, 'contact' | 'customer' | 'sender'>): string => (m.customer ? `${m.contact?.title?.trim().split(/\s+/)[0] || m.sender.split('@')[0]!} at ${m.customer.name}` : m.sender);

/** The customer mail these desks owe, as rows of the queue. */
export async function mailRows(ctx: AppContext, p: Principal, desks: readonly MyDesk[], now = Date.now()): Promise<DeskRow[]> {
  const mails = await mailOwed(ctx, p, desks, now);
  if (!mails.length) return [];
  const unnamed = mails.flatMap((m) => (m.customer ? [] : [m.sender]));
  const [ways, promised, labels, people] = await Promise.all([waysOf(ctx.dbRead, p.orgId, desks.map((d) => d.id)), promisedBy(ctx.dbRead, desks), ownerLabels(ctx.dbRead, mails.flatMap((m) => m.to.map((id) => ({ kind: 'user' as const, id })))), usersAt(ctx, p.orgId, unnamed)]);
  const person = new Map(people.map((x) => [x.address, x]));
  return mails
    .map((m): DeskRow => {
      const { rules, calendar } = ways.get(m.desk.id)!;
      const mine = m.to.includes(p.userId);
      const answer = promised.get(m.desk.id) ?? rules.reply.usual;
      const due = calendar.after(m.at, answer);
      const late = calendar.between(m.at, now) - answer;
      const they = person.get(m.sender);
      const came = `It came to ${mine ? 'your own mailbox' : m.to.length ? 'their own mailbox' : "the desk's address, and no ticket took it"}.`;
      return {
        id: `mail:${m.key}`,
        kind: 'mail',
        title: m.subject,
        from: fromWhom(m),
        customer: m.customer ?? (they ? { key: personKey(they.id), name: they.name || m.sender } : { key: addressKey(m.sender), name: m.sender }),
        ...(m.contact ? { contact: m.contact.key } : {}),
        since: new Date(m.at).toISOString(),
        says: m.customer ? came : `Nobody has said which customer this is. ${came}`,
        ...(desks.length > 1 ? { desk: m.desk.name } : {}),
        ...(mine ? { mine: true as const } : {}),
        ...(m.to.length ? { of: mine ? p.userId : m.to[0]!, owner: labels.get(`user:${mine ? p.userId : m.to[0]!}`) ?? 'someone' } : {}),
        ...(due !== undefined ? { owed: { what: 'answer' as const, at: new Date(due).toISOString(), ...(late >= 0 ? { late } : {}) } } : {}),
      };
    })
    .sort(byOwed(now));
}
