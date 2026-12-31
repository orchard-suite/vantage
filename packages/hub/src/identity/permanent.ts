/**
 * The permanent link (VAN-3045): `x/<id>` in a tool, `/x/<id>` on the
 * web. It names a thing by its id alone, so it never breaks, and it opens
 * at the address the thing has now. The readable address works too.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, notFound } from '../http.ts';
import { parseAddress, type Address } from '../text/address.ts';
import { goneAnswer } from './reach.ts';
import { resolve, type Found } from './resolve.ts';
import { addressesOf, thingsById, type Thing } from './things.ts';

/** The thing an id names, as it stands: not found when no thing has it, gone when it was deleted. */
export async function permanentThing(ctx: Pick<AppContext, 'db'>, orgId: string, id: string): Promise<Found & { address: string }> {
  const found = await resolve(ctx.db, orgId, `x/${id}`);
  if (!found) throw notFound(`x/${id}`);
  if (found.thing.deleted_at) throw await goneAnswer(ctx.db, found.thing, `x/${id}`);
  if (found.address === undefined) throw notFound(`x/${id}`);
  return { ...found, address: found.address };
}

/** A permanent address as the address the thing has now, with the part it named. */
export async function permanentAddress(ctx: Pick<AppContext, 'db'>, p: Principal, id: string, part?: string): Promise<Address> {
  const found = await permanentThing(ctx, p.orgId, id);
  return parseAddress(part === undefined ? found.address : `${found.address.split('#')[0]}#${part}`);
}

/** The hub page a thing opens at, from the root of the site. */
export async function thingPath(ctx: Pick<AppContext, 'db'>, thing: Thing): Promise<string> {
  const enc = (s: string): string => encodeURIComponent(s);
  // Every thing up to its workspace, and for a page the view that shows it.
  const chain = new Map<string, Thing>([[thing.id, thing]]);
  for (let t: Thing | undefined = thing; t && t.kind !== 'workspace' && t.kind !== 'record' && t.kind !== 'item'; ) {
    const [home] = await thingsById(ctx.db, thing.org_id, [t.home_id]);
    if (!home) break;
    chain.set(home.id, home);
    t = home;
  }
  const ws = thing.workspace_id ? (await thingsById(ctx.db, thing.org_id, [thing.workspace_id]))[0] : undefined;
  if (!ws) throw notFound(`x/${thing.id}`);
  const docOf = (t: Thing): Thing | undefined => {
    let c: Thing | undefined = t;
    while (c && c.kind !== 'document') c = chain.get(c.home_id);
    return c;
  };
  const docPath = (t: Thing): string => {
    const doc = docOf(t);
    if (!doc) throw notFound(`x/${thing.id}`);
    return `/w/${enc(ws.name)}/${enc(doc.name)}`;
  };
  const shownBy = async (page: Thing): Promise<string | undefined> =>
    (await ctx.db.query<{ name: string }>("select name from things where home_id = $1 and kind = 'view' and path = $2 and deleted_at is null limit 1", [page.home_id, page.name]))[0]?.name;
  const at = async (t: Thing): Promise<string> => {
    switch (t.kind) {
      case 'workspace':
        return `/w/${enc(t.name)}`;
      case 'document':
        return docPath(t);
      case 'view':
      case 'box':
        return `${docPath(t)}#${enc(t.name)}`;
      case 'claim':
        return docPath(t);
      case 'page': {
        const view = await shownBy(t);
        return `${docPath(t)}${view ? `#${enc(view)}` : ''}`;
      }
      case 'section': {
        const home = chain.get(t.home_id);
        const view = home?.kind === 'page' ? await shownBy(home) : home?.name;
        return `${docPath(t)}${view ? `#${enc(view)}` : ''}`;
      }
      case 'record':
      case 'item': {
        const address = (await addressesOf(ctx.db, t.org_id, [t])).get(t.id);
        if (!address) throw notFound(`x/${thing.id}`);
        return `/w/${enc(ws.name)}/${t.kind === 'record' ? 'decisions' : 'work'}/${enc(address)}`;
      }
      case 'comment': {
        const [home] = await thingsById(ctx.db, t.org_id, [t.home_id]);
        if (!home) throw notFound(`x/${thing.id}`);
        return `${await at(home)}#comment-${enc(t.id)}`;
      }
      default:
        throw new HttpError(404, `x/${thing.id} has no page of its own`);
    }
  };
  return at(thing);
}
