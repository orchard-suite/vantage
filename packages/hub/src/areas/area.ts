/**
 * A person's restricted area (VAN-2023, VAN-2025): a hidden workspace an
 * org admin turns on for one person, a part of their personal space. Its
 * kind is `area`: never a team space, under no scope. It sits at
 * the restricted level, so estate reach never opens it (`authz.ts`). It
 * takes no grants, and nothing in it leaves the hub: no guest link, no
 * publication, no search index. Turning it off archives it whole; turning
 * it on again brings the same area back.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { randomId } from '../crypto.ts';
import { badRequest, forbidden } from '../http.ts';
import type { Principal } from '../auth/principal.ts';
import { holds, levelOf } from '../scopes/level.ts';
import { RESTRICTED } from '../authz.ts';
import { indexWorkspaceItems } from '../tracking/store.ts';

/** The name a person's area goes by inside their own space. */
export const AREA_NAME = 'Restricted';

/** Whether a workspace is one person's own: their personal space, or the area inside it. Each keeps its person's journal. */
export const ownSpace = (ws: { readonly kind: string }): boolean => ws.kind === 'personal' || ws.kind === 'area';

/** The refusal for placing an area or changing its level: it sits inside its person's space, restricted, under no scope (VAN-2025). */
export function unplaced(ws: { readonly kind: string; readonly slug: string }, what: string): void {
  if (ws.kind === 'area') throw badRequest(`${ws.slug} is a restricted area, part of its person's own space: it takes no ${what}`);
}

/** What an exit reads of a workspace. */
export interface Leveled {
  readonly level: string | null;
}

/** Whether what a workspace holds may leave the hub: never from a restricted one. */
export const mayLeave = (ws: Leveled): boolean => ws.level !== RESTRICTED;

/** The refusal every exit gives for a restricted workspace. */
export function staysIn(ws: Leveled & { readonly slug: string }, what: string): void {
  if (!mayLeave(ws)) throw forbidden(`${ws.slug} is restricted: ${what} never leaves it`);
}

interface AreaRow {
  readonly id: string;
  readonly slug: string;
  readonly disabled_at: Date | null;
}

/** A person's area, live or archived; none when it was never turned on. */
export async function areaOf(db: Db, orgId: string, userId: string): Promise<AreaRow | undefined> {
  return maybe<AreaRow>(db, "select a.id, a.slug, a.disabled_at from workspaces a join workspaces p on p.id = a.area_of where p.org_id = $1 and p.owner_user_id = $2 and p.kind = 'personal' order by a.disabled_at nulls first limit 1", [orgId, userId]);
}

/** Turns a person's area on or off. Call inside a transaction; the caller audits. */
export async function setArea(tx: Db, log: Logger, orgId: string, userId: string, on: boolean): Promise<string | undefined> {
  const area = await areaOf(tx, orgId, userId);
  if (!on) {
    if (!area || area.disabled_at) return area?.slug;
    await tx.query('update workspaces set disabled_at = now(), purge_after = null where id = $1', [area.id]);
    await indexWorkspaceItems(tx, area.id, false);
    log.info('area.off', { userId, workspaceId: area.id });
    return area.slug;
  }
  if (area) {
    if (area.disabled_at) {
      await tx.query('update workspaces set disabled_at = null, purge_after = null where id = $1', [area.id]);
      await indexWorkspaceItems(tx, area.id, true);
      log.info('area.on', { userId, workspaceId: area.id, back: true });
    }
    return area.slug;
  }
  const home = await maybe<{ id: string; slug: string; name: string }>(tx, "select id, slug, name from workspaces where org_id = $1 and owner_user_id = $2 and kind = 'personal' limit 1", [orgId, userId]);
  if (!home) throw forbidden('the person has no personal space yet; they sign in once first');
  let slug = `${home.slug}-restricted`;
  for (let i = 2; await maybe(tx, 'select 1 as x from workspaces where org_id = $1 and slug = $2', [orgId, slug]); i++) slug = `${home.slug}-restricted-${i}`;
  const id = randomId();
  await tx.query("insert into workspaces (id, org_id, kind, name, slug, owner_user_id, level, area_of) values ($1, $2, 'area', $3, $4, $5, $6, $7)", [id, orgId, `${home.name} (restricted)`, slug, userId, RESTRICTED, home.id]);
  log.info('area.on', { userId, workspaceId: id, back: false });
  return slug;
}

/** Whether the caller acts in a person's own session: never a background run or an automation token. */
export const inSession = (p: Pick<Principal, 'background' | 'token'>): boolean => !p.background && p.token?.kind !== 'automation';

/** What a move reads of the workspace a thing leaves. */
export interface Leaving extends Leveled {
  readonly slug: string;
  readonly area_of: string | null;
  readonly owner_user_id: string | null;
}

/**
 * Refuses a move that would lower a thing's level (VAN-2015): a thing goes only into a workspace at
 * its level or higher. The one way down is a person taking what is theirs out of their own area, in
 * their own session; a background run never does (VAN-2023).
 */
export function mayGo(actor: { readonly userId: string; readonly inSession: boolean }, what: string, from: Leaving, to: Leveled & { readonly slug: string }): void {
  const was = levelOf(from.level);
  const into = levelOf(to.level);
  if (holds(into, was)) return;
  if (from.area_of && from.owner_user_id === actor.userId && actor.inSession) return;
  if (from.area_of) throw forbidden(`${what} sits in ${from.slug}, a restricted area: only its person takes things out of it, in their own session, never a background run`);
  throw badRequest(`${what} sits in ${from.slug}, which is ${was}; ${to.slug} is ${into}, and a thing goes only into a workspace at its level or higher (VAN-2015). Move it to a ${was} workspace, or have the owner lower its level first`);
}

/** The refusal for sharing an area or handing it over: it opens only to its person. */
export function alone(ws: { readonly area_of: string | null; readonly slug: string }): void {
  if (ws.area_of) throw forbidden(`${ws.slug} is a restricted area: it opens only to its person, and is never shared or handed over`);
}
