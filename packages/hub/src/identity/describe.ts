/**
 * One thing as a reader may see it (VAN-3045): its id, its kind, where it
 * is now, its permanent address and page, and every address it had
 * before. A reader who may not open it is told it exists and who can
 * grant access (reach.ts).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspaceById } from '../authz.ts';
import { notFound } from '../http.ts';
import { goneAnswer } from './reach.ts';
import { linkedFrom, type LinkedFrom } from './linked.ts';
import { resolve, type Found } from './resolve.ts';
import { permanentThing, thingPath } from './permanent.ts';
import { addressesOf, aliasesOfThings, permanentAddress, permanentPath, type Thing, type ThingKind } from './things.ts';

export interface ThingCard {
  readonly id: string;
  readonly kind: ThingKind;
  readonly address: string;
  /** `x/<id>`: the address that never changes. */
  readonly permanent: string;
  /** The hub page it opens at, and the one that never changes. */
  readonly url: string;
  readonly permanentUrl: string;
  /** The address given was one it held before. */
  readonly moved: boolean;
  /** Every address it held before, oldest first. */
  readonly aliases: readonly string[];
  /** What links to it, from the one link index. */
  readonly linkedFrom: LinkedFrom;
}

/** The addresses a thing held before, oldest first, as text. */
export async function aliasAddresses(ctx: Pick<AppContext, 'db'>, thing: Thing): Promise<string[]> {
  const rows = await aliasesOfThings(ctx.db, [thing.id]);
  // Each old place reads as the thing would if it sat there: the same home chain, the old name.
  const stand = rows.map((r, i): Thing => ({ ...thing, id: `${thing.id}\0${i}`, kind: r.kind, home_id: r.home_id, name: r.name }));
  const at = await addressesOf(ctx.db, thing.org_id, stand);
  return stand.map((t) => at.get(t.id)).filter((a): a is string => a !== undefined);
}

/** The thing an address names, for a reader who may open it; a closed, gone, or unknown one answers as reach.ts says. */
export async function describe(ctx: AppContext, p: Principal, text: string): Promise<ThingCard> {
  const found = text.trim().replace(/^\/+/, '').startsWith('x/') ? await permanentThing(ctx, p.orgId, text.trim().replace(/^\/+/, '').slice(2)) : await resolve(ctx.db, p.orgId, text);
  if (!found) throw notFound(text);
  return card(ctx, p, found);
}

async function card(ctx: AppContext, p: Principal, found: Found): Promise<ThingCard> {
  const t = found.thing;
  if (t.deleted_at) throw await goneAnswer(ctx.db, t, found.address ?? permanentAddress(t.id));
  if (!t.workspace_id || found.address === undefined) throw notFound(permanentAddress(t.id));
  await requireWorkspaceById(ctx.db, p, t.workspace_id, 'viewer', { over: 'membership' });
  const base = ctx.config.PUBLIC_URL;
  return {
    id: t.id,
    kind: t.kind,
    address: found.address,
    permanent: permanentAddress(t.id),
    url: `${base}${await thingPath(ctx, t)}`,
    permanentUrl: `${base}${permanentPath(t.id)}`,
    moved: found.moved,
    aliases: await aliasAddresses(ctx, t),
    linkedFrom: await linkedFrom(ctx, p, t),
  };
}
