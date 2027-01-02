/**
 * The person a request is filed for, or who is added to one (VAN-3155
 * point 3): named by their address, and one who may file in its space. The
 * space's team, and an app that vouches for its people, may name someone
 * the hub has not met: they become a pending person, who hears each step
 * by mail and is known the day they sign in. Anyone else names only people
 * the hub knows, so no one but the team sends mail to a new address.
 */
import type { AppContext } from '../context.ts';
import { normalAddress } from '../auth/address.ts';
import { holdersOf, outsidePerson, personVouched } from '../auth/people.ts';
import type { Principal } from '../auth/principal.ts';
import { requireFiles } from '../filers.ts';
import { badRequest, forbidden } from '../http.ts';
import type { KindRow } from './kinds.ts';
import { isRequest } from './risk.ts';

/** The person an address names, who may file in the space; throws where it names nobody who may. */
export async function personWhoMayAsk(ctx: AppContext, p: Principal, workspaceId: string, address: string, vouches: boolean): Promise<string> {
  const email = normalAddress(address);
  if (!email) throw badRequest(`${address} is no address the hub reads; name the person by their email`);
  const held = (await holdersOf(ctx.db, p.orgId, [email])).get(email);
  if (held?.disabled) throw badRequest(`${address} asks for nothing here: their account is disabled`);
  if (!held && !vouches) throw badRequest(`nobody here goes by ${address}; the space's team may add someone who has not signed in yet`);
  // Someone the hub has not met files where the whole organization does, and is made only once that is known.
  await requireFiles(ctx.db, p, workspaceId, { asker: held?.userId ?? '' });
  return held?.userId ?? (await personVouched(ctx.db, p.orgId, email))!.userId;
}

/** Whom a new request is filed for, and who files it; undefined where its filer asks for themselves. A member of the space's team files for someone else, and so does an app for the person it signs in. */
export async function filedForOther(ctx: AppContext, p: Principal, kind: KindRow, input: { readonly for?: string | undefined; readonly asker?: string | undefined; readonly customer?: { readonly name?: string | undefined } | undefined }, team: boolean): Promise<{ readonly askerId: string; readonly filedBy: string } | undefined> {
  if (input.for === undefined) return undefined;
  if (!isRequest(kind.definition)) throw badRequest(`only a request is filed for another person; a ${kind.name} is work, and its owner says who answers for it`);
  // A customer's mail: whoever brings it works the desk, and the customer may file nowhere themselves.
  if (input.customer) {
    const from = await outsidePerson(ctx.db, p.orgId, input.for, input.customer.name);
    if (!from) throw badRequest(`${input.for} is no address the hub reads`);
    if (from.disabled) throw badRequest(`${input.for} asks for nothing here: their account is disabled`);
    return from.userId === p.userId ? undefined : { askerId: from.userId, filedBy: p.userId };
  }
  const filedBy = p.module ? input.asker : p.userId;
  if (!filedBy || !(p.module || team)) throw forbidden('only the team of a space files a request there for another person; file it as yourself, then add them to it');
  const askerId = await personWhoMayAsk(ctx, p, kind.workspace_id, input.for, true);
  return askerId === filedBy ? undefined : { askerId, filedBy };
}
