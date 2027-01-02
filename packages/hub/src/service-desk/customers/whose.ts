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
import { addressesOf, knownAt, type KnownAs } from './known.ts';
import { personKey, type Customer } from './shape.ts';

/** The most customers asked of the catalog by key in one look. */
const ASKED = 60;

/** A ticket's customer, and the person there who asked, by the catalog's key. */
export interface Whose extends Customer {
  readonly contact?: string;
}

/** What the catalog already said in the same look, by address and by key. */
export interface Said {
  readonly byAddress: ReadonlyMap<string, Customer>;
  readonly byKey: ReadonlyMap<string, Customer>;
}

const UNSAID: Said = { byAddress: new Map(), byKey: new Map() };

/** The kinds of the catalog a customer is: what its calls and its mail are tied to. */
export const customerKinds = (ctx: AppContext): readonly string[] => [dayCalls(ctx.config)?.customer.kind, deskMail(ctx.config)?.customer.kind].filter((k) => k !== undefined);

/** The customer of each of these tickets, by the ticket's id. */
export async function customersOf(ctx: AppContext, p: Principal, tickets: readonly { readonly id: string; readonly askerId: string | null; readonly about?: string }[], said: Said = UNSAID): Promise<ReadonlyMap<string, Whose>> {
  // A ticket may be about a service or a machine; only a customer of the calls or the mail is one here.
  const kinds = customerKinds(ctx);
  const aboutOf = (t: { readonly about?: string }): ThingRef | undefined => {
    const thing = t.about?.startsWith(`${HUB_CATALOG}:`) ? thingOf(t.about) : undefined;
    return thing && kinds.includes(thing.kind) ? thing : undefined;
  };
  const abouts = new Map(tickets.flatMap((t) => { const a = aboutOf(t); return a ? [[`${a.kind}:${a.key}`, a] as const] : []; }));
  const askers = [...new Set(tickets.flatMap((t) => t.askerId ?? []))];
  const missing = [...abouts].filter(([key]) => !said.byKey.has(key)).slice(0, ASKED);
  const r = kinds.length && tickets.length ? await readerFor(ctx, p) : undefined;
  const [found, { addresses, known }, labels, name] = await Promise.all([
    Promise.all(r ? missing.map(([key, a]) => asThey(async () => { const t = await thingAt(r, a.kind, a.key); return [key, { key, name: t.title ?? t.key }] as const; }, undefined)) : []),
    addressesOf(ctx, askers).then(async (all) => ({ addresses: all, known: r ? await knownAt(ctx, r, all.map((a) => a.address)) : new Map<string, KnownAs>() })),
    ownerLabels(ctx.dbRead, askers.map((id) => ({ kind: 'user' as const, id }))),
    namesFor(ctx.dbRead, p.orgId),
  ]);
  const named = new Map([...said.byKey, ...found.flatMap((x) => (x ? [x] : []))]);
  const byAsker = new Map<string, KnownAs>();
  for (const a of addresses) {
    const [as, had] = [known.get(a.address), byAsker.get(a.id)];
    const [customer, contact] = [as?.customer ?? said.byAddress.get(a.address) ?? had?.customer, as?.contact ?? had?.contact];
    if (customer || contact) byAsker.set(a.id, { ...(customer ? { customer } : {}), ...(contact ? { contact } : {}) });
  }
  return new Map(
    tickets.map((t) => {
      const a = aboutOf(t);
      const as = t.askerId ? byAsker.get(t.askerId) : undefined;
      const label = t.askerId ? labels.get(`user:${t.askerId}`) : undefined;
      const c = (a ? named.get(`${a.kind}:${a.key}`) : undefined) ?? as?.customer ?? { key: personKey(t.askerId ?? t.id), name: label ? name(label) : 'Someone' };
      return [t.id, { ...c, ...(as?.contact ? { contact: as.contact } : {}) }] as const;
    }),
  );
}
