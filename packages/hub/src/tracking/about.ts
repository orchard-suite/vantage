/**
 * What an item is about: a thing in the estate's catalog (VAN-3160), a
 * customer, a laptop, or a service, whatever the catalog calls it. The link
 * keeps `<connector>:<kind>:<key>` as it was written. The connector is a
 * catalog connector of the item's own space, or `catalog`, the hub's own
 * read of the catalog, so an item of any space can name a thing. Nothing
 * else of the thing is kept: its title and its facts are read from the
 * catalog, as the reader, each time they are shown.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { HttpError, badRequest } from '../http.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { readerFor } from '../widgets/panel/orrery.ts';
import { aboutThing, HUB_CATALOG, thingOf, type ThingRef } from './thing-ref.ts';

/** `<connector>:<entity>`, as a bound box names a thing a connector reads. */
const ABOUT = /^([a-z0-9][a-z0-9-]*):(.+)$/;

/** The one form an `about` link of an item in a space is kept in, or a refusal that says what it may name. */
export async function aboutTarget(ctx: AppContext, p: Principal, workspaceId: string, target: string): Promise<string> {
  const t = target.trim();
  const m = ABOUT.exec(t);
  if (!m) throw badRequest(`about names a thing in the catalog as <connector>:<kind>:<key>, such as catalog:sw_service:github/acme/shop; got ${t}`);
  const source = await maybe<{ connector: string }>(ctx.db, 'select connector from sources where workspace_id = $1 and slug = $2', [workspaceId, m[1]]);
  if (source?.connector === 'orrery') return t;
  if (m[1] === HUB_CATALOG && catalogAsk(ctx.config)) return seenThing(ctx, p, t);
  if (source) throw badRequest(`${m[1]} reads ${source.connector}, not the catalog; about names a thing through a catalog connector`);
  throw badRequest(`this space has no connector ${m[1]}; about names a thing as ${HUB_CATALOG}:<kind>:<key>, or through a catalog connector of the item's own space`);
}

/** What a new item is about, each thing once: the ones its writer names, checked as them, and the ones the hub itself read from the catalog. */
export const aboutTargets = async (ctx: AppContext, p: Principal, workspaceId: string, named: readonly string[], read: readonly ThingRef[]): Promise<string[]> => [...new Set([...read.map(aboutThing), ...(await Promise.all([...new Set(named)].map((t) => aboutTarget(ctx, p, workspaceId, t))))])];

/** A thing named through the hub's own read is one the writer can see there now, so no link names a thing that is not. */
async function seenThing(ctx: AppContext, p: Principal, t: string): Promise<string> {
  const thing = thingOf(t);
  if (!thing) throw badRequest(`about names a thing by its kind and its key, ${HUB_CATALOG}:<kind>:<key>, such as catalog:sw_service:github/acme/shop; got ${t}`);
  try {
    await (await readerFor(ctx, p))!.call('GET', `/v1/entities/${encodeURIComponent(thing.kind)}/${encodeURIComponent(thing.key)}`);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) throw badRequest(`the catalog shows you no ${thing.kind} ${thing.key}; name a thing you can open there`);
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, 'the catalog did not answer, so the hub cannot tell whether the thing is there; try again');
  }
  return t;
}

/** Every form an `about` link may name one thing in: through the hub's own read, and through each catalog connector the organization has. */
export async function aboutForms(db: Db, orgId: string, thing: string): Promise<string[]> {
  const slugs = await db.query<{ slug: string }>("select distinct slug from sources where org_id = $1 and connector = 'orrery'", [orgId]);
  return [...new Set([HUB_CATALOG, ...slugs.map((s) => s.slug)])].map((s) => `${s}:${thing}`);
}
