/**
 * A person the organization's catalog lists and the hub has not met
 * (VAN-3155 point 15). The first thing someone does may be to write to a
 * team, so an address nobody holds is looked for among the people the scope
 * setting's catalog reads. The person it lists becomes a pending person, by
 * the addresses and the name their entry gives, as a steward does before
 * their first sign-in; one who is here by another of those addresses learns
 * this one.
 */
import type { AppContext } from '../context.ts';
import { stewardPeople } from '../auth/identity.ts';
import { holdersOf } from '../auth/people.ts';
import { catalogConnector } from '../scopes/catalog.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { observedModel } from '../sources/repo.ts';
import { addressesOf } from './managers.ts';

/** Who holds an address now, or the person the catalog lists by it, let in; undefined when it is neither. */
export async function holderOrListed(ctx: AppContext, orgId: string, address: string): Promise<{ readonly userId: string; readonly disabled: boolean } | undefined> {
  const holder = async () => (await holdersOf(ctx.db, orgId, [address])).get(address);
  const held = await holder();
  if (held) return held;
  const setting = await scopeSetting(ctx.db, orgId);
  if (setting.source !== 'catalog' || !setting.catalog.people) return undefined;
  const { kind } = setting.catalog.people;
  const source = await catalogConnector(ctx, orgId, setting.catalog);
  if (!source) return undefined;
  const entries = Object.values((await observedModel(ctx.db, source.id)).model.entities)
    .filter((e) => e.missingSince === undefined && (e.type === kind || e.tags.includes(kind)))
    .map((e) => ({ name: e.name, addresses: addressesOf(e.facts, setting.catalog.addresses) }))
    .filter((e) => e.addresses.includes(address));
  // An address two entries list names nobody for certain.
  if (entries.length !== 1) return undefined;
  await ctx.db.transaction((tx) => stewardPeople(tx, ctx.log, orgId, entries));
  return holder();
}
