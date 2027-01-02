/**
 * Whose customer each ticket is (VAN-5108 point 3): the one its mail was
 * brought for, else the one the catalog knows its asker's address under,
 * else whoever asked, by name. Names are the catalog's, read as the person
 * who looks.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { thingAt } from '../../day/calls/catalog.ts';
import { dayCalls } from '../../day/calls/setting.ts';
import { HUB_CATALOG, thingOf, type ThingRef } from '../../tracking/thing-ref.ts';
import { ownerLabels } from '../../tracking/owner.ts';
import { asThey, readerFor } from '../../widgets/panel/orrery.ts';
import { namesFor } from '../../web/people.ts';
import { deskMail } from '../mail-setting.ts';
import type { Customer } from './catalog.ts';
import type { RecordTicket } from './record.ts';

/** The most customers asked of the catalog by key in one look. */
const ASKED = 60;

/** The customer of each of these tickets, by the ticket's id. `known` says what the catalog already named, by address and by key. */
export async function customersOf(ctx: AppContext, p: Principal, tickets: readonly RecordTicket[], known: { readonly byAddress: ReadonlyMap<string, Customer>; readonly byKey: ReadonlyMap<string, Customer> }): Promise<ReadonlyMap<string, Customer>> {
  // A ticket may be about a service or a machine; only a customer of the calls or the mail is one here.
  const kinds = [dayCalls(ctx.config)?.customer.kind, deskMail(ctx.config)?.customer.kind];
  const aboutOf = (t: RecordTicket): ThingRef | undefined => {
    const thing = t.about?.startsWith(`${HUB_CATALOG}:`) ? thingOf(t.about) : undefined;
    return thing && kinds.includes(thing.kind) ? thing : undefined;
  };
  const abouts = new Map(tickets.flatMap((t) => { const a = aboutOf(t); return a ? [[`${a.kind}:${a.key}`, a] as const] : []; }));
  const askers = [...new Set(tickets.map((t) => t.askerId))];
  const missing = [...abouts].filter(([key]) => !known.byKey.has(key)).slice(0, ASKED);
  const r = missing.length ? await readerFor(ctx, p) : undefined;
  const [found, addresses, labels, name] = await Promise.all([
    Promise.all(r ? missing.map(([key, a]) => asThey(async () => { const t = await thingAt(r, a.kind, a.key); return [key, { key, name: t.title ?? t.key }] as const; }, undefined)) : []),
    ctx.dbRead.query<{ id: string; address: string }>('select user_id as id, address from person_addresses where user_id = any($1::text[]) order by learned_at', [askers]),
    ownerLabels(ctx.dbRead, askers.map((id) => ({ kind: 'user' as const, id }))),
    namesFor(ctx.dbRead, p.orgId),
  ]);
  const named = new Map([...known.byKey, ...found.flatMap((x) => (x ? [x] : []))]);
  const byAsker = new Map(addresses.flatMap((a) => { const c = known.byAddress.get(a.address.toLowerCase()); return c ? [[a.id, c] as const] : []; }));
  return new Map(
    tickets.map((t) => {
      const a = aboutOf(t);
      const c = (a ? named.get(`${a.kind}:${a.key}`) : undefined) ?? byAsker.get(t.askerId);
      const label = labels.get(`user:${t.askerId}`);
      return [t.id, c ?? { key: `person:${t.askerId}`, name: label ? name(label) : 'Someone' }] as const;
    }),
  );
}
