/**
 * Areas (VAN-2023, VAN-2025, VAN-2033): a workspace of kind
 * `area` that belongs to one space. A person's own area, named Restricted,
 * is a hidden workspace a Platform admin turns on for one person: it takes
 * no grants and opens only to its person. A space's area is named for what
 * it protects (Legal, Security): its grants are the people it clears, and
 * its steward alone moves a thing out. Both sit at the restricted level, so
 * estate reach never opens them (`authz.ts`), and nothing in them leaves
 * the hub: no guest link, no publication, no search index. An area sits
 * under no scope: it is part of its space.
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
import { audit } from '../audit.ts';
import { AREA_NAME } from './words.ts';
import { areaDefinition, definitionText } from './definitions.ts';
import { once } from '../load/loader.ts';

/** What tells one area from another: its kind, and whose it is. */
export interface AreaShape {
  readonly kind: string;
  readonly owner_user_id: string | null;
}

/** Whether a workspace is a person's own area, named Restricted (VAN-2025): the one kind of area with an owner. */
export const personalArea = (ws: AreaShape): boolean => ws.kind === 'area' && ws.owner_user_id !== null;

/** Whether a workspace is an area of a team's or a program's space (VAN-2033): Legal, Security, or a name from the estate's list. */
export const spaceArea = (ws: AreaShape): boolean => ws.kind === 'area' && ws.owner_user_id === null;

/** Whether a workspace is one person's own: their personal space, or the area inside it. Each keeps its person's journal. */
export const ownSpace = (ws: AreaShape): boolean => ws.kind === 'personal' || personalArea(ws);

/** The refusal for placing an area or changing its level: it sits inside its space, under no scope (VAN-2025, VAN-2033). */
export function unplaced(ws: { readonly kind: string; readonly slug: string }, what: string): void {
  if (ws.kind === 'area') throw badRequest(`${ws.slug} is an area, part of its space: it takes no ${what}`);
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
  return once(`area-of\n${orgId}\n${userId}`, ['workspaces'], () => maybe<AreaRow>(db, "select a.id, a.slug, a.disabled_at from workspaces a join workspaces p on p.id = a.area_of where p.org_id = $1 and p.owner_user_id = $2 and p.kind = 'personal' order by a.disabled_at nulls first limit 1", [orgId, userId]));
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
  await tx.query("insert into workspaces (id, org_id, kind, name, slug, owner_user_id, level, area_of, area_name) values ($1, $2, 'area', $3, $4, $5, $6, $7, $8)", [id, orgId, `${home.name} (restricted)`, slug, userId, RESTRICTED, home.id, AREA_NAME]);
  log.info('area.on', { userId, workspaceId: id, back: false });
  return slug;
}

/** Whether the caller acts in a person's own session: never a background run or an automation token. */
export const inSession = (p: Pick<Principal, 'background' | 'token'>): boolean => !p.background && p.token?.kind !== 'automation';

/** What a move reads of the workspace a thing leaves. */
export interface Leaving extends Leveled {
  readonly id: string;
  readonly slug: string;
  readonly area_of: string | null;
  readonly owner_user_id: string | null;
  readonly steward_user_id: string | null;
}

/** Who moves a thing, and why: a move out of a space's area keeps both (VAN-2033 point 7), and a move in names what it is (VAN-2040). */
export interface Mover {
  readonly userId: string;
  readonly inSession: boolean;
  readonly why?: string | undefined;
  /** What the thing is, as one of the kinds the area it goes into holds. */
  readonly as?: string | undefined;
  /** The hub carries it for a one-time act that already decided the move (a fold, a narrowing retired): no kind is asked. */
  readonly carried?: boolean | undefined;
}

/** A thing leaving an area for a place more people read, or going into an area of a space: the caller audits it with the move. */
export type AreaCrossing =
  | { readonly way: 'out'; readonly areaId: string; readonly area: string; readonly what: string; readonly why: string | null }
  | { readonly way: 'in'; readonly areaId: string; readonly area: string; readonly what: string; readonly as: string };

/** What a move reads of the workspace a thing goes into. */
export type Entering = Leveled & AreaShape & { readonly id: string; readonly slug: string; readonly area_name: string | null };

/**
 * Judges a move across workspaces. Into an area of a space (VAN-2040), the thing names one of the
 * kinds the area's definition holds, or the move is refused with the definition, so the mover judges
 * again: a thing stays in its space unless it surely must be hidden. Out, a move never lowers a
 * thing's level (VAN-2015) but one way: a person takes what is theirs out of their own area, and a
 * space's area's steward takes a thing out of it, saying why; each in their own session, never a
 * background run (VAN-2023, VAN-2033). Answers the crossing for the caller to audit.
 */
export async function mayGo(db: Db, orgId: string, actor: Mover, what: string, from: Leaving, to: Entering): Promise<AreaCrossing | undefined> {
  if (spaceArea(to) && from.id !== to.id && !actor.carried) return { way: 'in', areaId: to.id, area: to.slug, what, as: await kindIn(db, orgId, actor, what, to) };
  const was = levelOf(from.level);
  const into = levelOf(to.level);
  if (holds(into, was)) return undefined;
  const why = actor.why?.trim() || null;
  if (from.area_of && from.owner_user_id !== null) {
    if (from.owner_user_id === actor.userId && actor.inSession) return { way: 'out', areaId: from.id, area: from.slug, what, why };
    throw forbidden(`${what} sits in ${from.slug}, a restricted area: only its person takes things out of it, in their own session, never a background run`);
  }
  if (from.area_of) {
    if (from.steward_user_id !== actor.userId || !actor.inSession) throw forbidden(`${what} sits in ${from.slug}, an area of its space: only its steward takes things out of it, in their own session, never a background run`);
    if (!why) throw badRequest(`say why ${what} leaves ${from.slug} (why): a move out of an area is kept with who and why`);
    return { way: 'out', areaId: from.id, area: from.slug, what, why };
  }
  throw badRequest(`${what} sits in ${from.slug}, which is ${was}; ${to.slug} is ${into}, and a thing goes only into a space at its level or higher (VAN-2015). Move it to a ${was} space, or have the owner lower its level first`);
}

/** What a thing written straight into a workspace says of itself: the kind it is, unless the hub carries it. */
export type Placer = Pick<Mover, 'as' | 'carried'>;

/**
 * Judges a new thing written straight into a workspace, as mayGo judges a move (VAN-2040): into an
 * area of a space it names one of the kinds the area holds, or it is refused with the definition.
 * Answers the crossing for the caller to audit once the thing is made.
 */
export async function mayPlace(db: Db, orgId: string, placer: Placer, what: string, workspaceId: string): Promise<AreaCrossing | undefined> {
  if (placer.carried) return undefined;
  const to = await maybe<Entering>(db, 'select id, slug, kind, level, area_name, owner_user_id from workspaces where id = $1', [workspaceId]);
  return to && spaceArea(to) ? { way: 'in', areaId: to.id, area: to.slug, what, as: await kindIn(db, orgId, placer, what, to) } : undefined;
}

/** The kind a thing going into a space's area names, checked against the area's definition (VAN-2040). */
async function kindIn(db: Db, orgId: string, actor: Placer, what: string, to: Entering): Promise<string> {
  const definition = to.area_name ? await areaDefinition(db, orgId, to.area_name) : undefined;
  const named = actor.as?.trim().toLowerCase();
  const kind = named ? definition?.holds.find((k) => k.kind.toLowerCase() === named) : undefined;
  if (kind) return kind.kind;
  const rule = definition ? definitionText(definition) : `${to.area_name ?? to.slug} has no definition, so it takes nothing in; a Platform admin defines it (vantage_workspaces action areaNames)`;
  const said = named ? `${actor.as} is not what ${to.slug} holds` : `say what ${what} is (as) before it goes into ${to.slug}`;
  throw badRequest(`${said}. ${rule} A thing stays in its space unless it surely must be hidden (VAN-2040): keep ${what} in the space, or name its kind as as.`);
}

/** A move between two workspaces by id, judged as mayGo judges it; answers the crossing to audit once the move is made. */
export async function crossing(db: Db, orgId: string, mover: Mover, what: string, fromId: string, toId: string): Promise<AreaCrossing | undefined> {
  if (fromId === toId) return undefined;
  const rows = await db.query<Leaving & Entering>('select id, slug, kind, level, area_of, area_name, owner_user_id, steward_user_id from workspaces where id = any($1::text[])', [[fromId, toId]]);
  const from = rows.find((r) => r.id === fromId);
  const to = rows.find((r) => r.id === toId);
  return from && to ? mayGo(db, orgId, mover, what, from, to) : undefined;
}

/** Keeps a move out of an area, with who and why (VAN-2033 point 7), or into a space's area, with the kind it named (VAN-2040), in the audit log. */
export async function auditCrossing(db: Db, log: Logger, actor: { readonly orgId: string; readonly who: string; readonly surface: Principal['surface'] }, crossed: AreaCrossing | undefined, to: string): Promise<void> {
  if (!crossed) return;
  const details = crossed.way === 'out' ? { area: crossed.area, what: crossed.what, to, why: crossed.why } : { area: crossed.area, what: crossed.what, as: crossed.as };
  await audit(db, log, { orgId: actor.orgId, who: actor.who, what: `area.${crossed.way}`, surface: actor.surface, target: `workspace:${crossed.areaId}`, details });
}

/** The refusal for sharing an area or handing it over: a person's own opens only to its person; a space's clears people through its space (VAN-2033 point 3). */
export function alone(ws: AreaShape & { readonly area_of: string | null; readonly slug: string }): void {
  if (!ws.area_of) return;
  if (personalArea(ws)) throw forbidden(`${ws.slug} is a restricted area: it opens only to its person, and is never shared or handed over`);
  throw forbidden(`${ws.slug} is an area of its space: its space's owner clears people for it with vantage_workspaces action area, and it is never handed over`);
}
