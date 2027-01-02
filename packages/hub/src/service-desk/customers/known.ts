/**
 * Whom the estate's catalog knows an address as, and what the desk wrote to
 * them (VAN-3224): the person at a customer, by the addresses the catalog
 * holds for them, else the customer whose mail came from that address. Read
 * as the person who looks, and kept nowhere.
 */
import { normalAddress } from '../../auth/address.ts';
import type { AppContext } from '../../context.ts';
import { refsAt, some, textAt, textsAt, thingsOf, type Ref, type Thing } from '../../day/calls/catalog.ts';
import { dayCalls } from '../../day/calls/setting.ts';
import { asThey, type Reader } from '../../widgets/panel/orrery.ts';
import { deskMail } from '../mail-setting.ts';
import { wordsOn } from '../step.ts';
import type { Customer } from './shape.ts';

/** How many addresses one question to the catalog names, and the most one look asks of. */
const AT_ONCE = 50;
const MOST = 300;
/** The most tickets one look reads the words of. */
const TICKETS = 500;

export const customerRef = (r: Ref | undefined): Customer | undefined => (r ? { key: `${r.blueprint}:${r.key}`, name: r.title ?? r.key } : undefined);

export interface KnownAs {
  /** The person at the customer, by the catalog's key. */
  readonly contact?: string;
  readonly customer?: Customer;
}

const NONE = { things: [], total: 0 };

/** Each of these addresses the catalog knows, by address. */
export async function knownAt(ctx: AppContext, r: Reader, addresses: readonly string[]): Promise<ReadonlyMap<string, KnownAs>> {
  const [calls, mail] = [dayCalls(ctx.config)?.contact, deskMail(ctx.config)];
  const asked = [...new Set(addresses.flatMap((a) => normalAddress(a) ?? []))].slice(0, MOST);
  const out = new Map<string, KnownAs>();
  const each = async (of: readonly string[], read: (some: readonly string[]) => Promise<readonly Thing[]>): Promise<readonly Thing[]> => (await Promise.all(Array.from({ length: Math.ceil(of.length / AT_ONCE) }, (_, i) => read(of.slice(i * AT_ONCE, (i + 1) * AT_ONCE))))).flat();
  if (calls)
    for (const t of await each(asked, (of) => asThey(() => thingsOf(r, calls.kind, { filter: some(...of.map((a) => ({ field: 'emails', op: 'contains', value: a }))), fields: ['emails'], relations: [calls.customer] }), NONE).then((g) => g.things))) {
      const customer = customerRef(refsAt(t, calls.customer)[0]);
      for (const a of textsAt(t, 'emails').flatMap((e) => normalAddress(e) ?? [])) if (!out.has(a)) out.set(a, { contact: t.key, ...(customer ? { customer } : {}) });
    }
  const left = asked.filter((a) => !out.get(a)?.customer);
  if (mail)
    for (const t of await each(left, (of) => asThey(() => thingsOf(r, mail.mail, { filter: { and: [some(...of.map((a) => ({ field: 'sender', op: 'eq', value: a }))), { relation: mail.customer.relation, op: 'exists' }] }, fields: ['sender'], relations: [mail.customer.relation], sort: '-received_at' }), NONE).then((g) => g.things))) {
      const [a, customer] = [normalAddress(textAt(t, 'sender')), customerRef(refsAt(t, mail.customer.relation)[0])];
      if (a && customer && !out.get(a)?.customer) out.set(a, { ...out.get(a), customer });
    }
  return out;
}

/** A word of the desk to someone, and who wrote it. */
export interface Wrote {
  readonly at: number;
  readonly by: string;
}

/**
 * What these desks wrote to each person at a customer on their tickets since
 * a moment, by the catalog's key of that person, the oldest first. Whoever
 * called and then read an answer on their ticket is owed no call.
 */
export async function wroteTo(ctx: AppContext, r: Reader, desks: readonly string[], since: number): Promise<ReadonlyMap<string, readonly Wrote[]>> {
  const out = new Map<string, Wrote[]>();
  if (!dayCalls(ctx.config)?.contact || !desks.length) return out;
  const db = ctx.dbRead;
  const asked = await db.query<{ id: string; asker_id: string }>(`select i.id, i.asker_id from items i join item_kinds k on k.id = i.kind_id where i.workspace_id = any($1::text[]) and k.root = 'request' and i.asker_id is not null and i.updated_at >= $2 order by i.updated_at desc limit ${TICKETS}`, [[...desks], new Date(since)]);
  if (!asked.length) return out;
  const askerOf = new Map(asked.map((a) => [a.id, a.asker_id]));
  const [words, addresses] = await Promise.all([wordsOn(db, [...askerOf.keys()]), addressesOf(ctx, [...new Set(askerOf.values())])]);
  const ours = words.filter((w) => !w.theirs && !w.silent && w.actor_id && +w.at >= since);
  const spoken = new Set(ours.map((w) => askerOf.get(w.item_id)!));
  const mine = addresses.filter((a) => spoken.has(a.id));
  const known = await knownAt(ctx, r, mine.map((a) => a.address));
  const contact = new Map(mine.flatMap((a) => { const c = known.get(a.address)?.contact; return c ? [[a.id, c] as const] : []; }));
  for (const w of ours) {
    const c = contact.get(askerOf.get(w.item_id)!);
    if (c) out.set(c, [...(out.get(c) ?? []), { at: +w.at, by: w.actor_id! }]);
  }
  for (const all of out.values()) all.sort((a, b) => a.at - b.at);
  return out;
}

/** Every address the hub knows these people by, the oldest first. */
export const addressesOf = (ctx: AppContext, users: readonly string[]): Promise<readonly { readonly id: string; readonly address: string }[]> =>
  users.length ? ctx.dbRead.query<{ id: string; address: string }>('select user_id as id, lower(address) as address from person_addresses where user_id = any($1::text[]) order by learned_at', [[...users]]) : Promise.resolve([]);

/** The people of the hub who write from these addresses, by the name each goes by. */
export const usersAt = (ctx: AppContext, orgId: string, addresses: readonly string[]): Promise<readonly { readonly id: string; readonly address: string; readonly name: string | null }[]> =>
  addresses.length ? ctx.dbRead.query('select distinct a.user_id as id, lower(a.address) as address, u.display_name as name from person_addresses a join users u on u.id = a.user_id where a.org_id = $1 and lower(a.address) = any($2::text[])', [orgId, [...addresses]]) : Promise.resolve([]);

/** The first word of the desk to whoever made this call after they made it. */
export const wroteBack = (call: Thing, relation: string | undefined, at: number, wrote: ReadonlyMap<string, readonly Wrote[]> | undefined): Wrote | undefined => wrote?.get(refsAt(call, relation)[0]?.key ?? '')?.find((w) => w.at > at);
