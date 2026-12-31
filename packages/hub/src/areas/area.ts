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
 *
 * One area is wider than its space (VAN-2033 point 11): Everyone. It
 * protects nothing, so it sits at the general level; the whole organization
 * reads it and the space's authors write it. The grants that say so follow
 * the space's own (`everyone_area_sync` in the migrations). A thing goes in
 * only as a move its author makes on purpose, and never one that is marked
 * sensitive or comes from a restricted place.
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
import { AREA_NAME, EVERYONE } from './words.ts';
import { markedSensitive } from '../access/marked.ts';
import { areaDefinition, definitionText } from './definitions.ts';
import { spaces } from '../shared/facts.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** What tells one area from another: its kind, and whose it is. */
export interface AreaShape {
  readonly kind: string;
  readonly owner_user_id: string | null;
}

/** Whether a workspace is a person's own area, named Restricted (VAN-2025): the one kind of area with an owner. */
export const personalArea = (ws: AreaShape): boolean => ws.kind === 'area' && ws.owner_user_id !== null;

/** Whether a workspace is an area of a team's or a program's space (VAN-2033): Legal, Security, or a name from the estate's list. */
export const spaceArea = (ws: AreaShape): boolean => ws.kind === 'area' && ws.owner_user_id === null;

/** Whether a workspace is a space's Everyone area (VAN-2033 point 11): the one kind of area that protects nothing. */
export const everyoneArea = (ws: AreaShape & Pick<Leveled, 'level'>): boolean => spaceArea(ws) && ws.level === 'general';

/** Who reads an area, for a page to say it: its person alone, the people it clears, or the whole organization. */
export type AreaReaders = 'person' | 'cleared' | 'everyone';
export const areaReaders = (ws: AreaShape & Pick<Leveled, 'level'>): AreaReaders | undefined => (personalArea(ws) ? 'person' : everyoneArea(ws) ? 'everyone' : spaceArea(ws) ? 'cleared' : undefined);

/** Whether a workspace is one person's own: their personal space, or the area inside it. Each keeps its person's journal. */
export const ownSpace = (ws: AreaShape): boolean => ws.kind === 'personal' || personalArea(ws);

/** The refusal for placing an area or changing its level: it sits inside its space, under no scope (VAN-2025, VAN-2033). */
export function unplaced(ws: { readonly kind: string; readonly slug: string }, what: string): void {
  if (ws.kind === 'area') throw badRequest(`${ws.slug} is an area, part of its space: it takes no ${what}`);
}

/** What an exit reads of a workspace. */
export interface Leveled {
  readonly level: string | null;
  readonly area_of: string | null;
}

/** Whether what a workspace holds may leave the hub: never from a restricted one, nor from any area (VAN-2033 point 6). */
export const mayLeave = (ws: Leveled): boolean => ws.level !== RESTRICTED && ws.area_of === null;

/** The same rule as `mayLeave`, on a `workspaces` row by its alias. */
export const mayLeaveSql = (alias: string): string => `(${alias}.level is distinct from '${RESTRICTED}' and ${alias}.area_of is null)`;

/** The refusal every exit gives for a restricted workspace, or an area. */
export function staysIn(ws: Leveled & { readonly slug: string }, what: string): void {
  if (mayLeave(ws)) return;
  throw forbidden(ws.level === RESTRICTED ? `${ws.slug} is restricted: ${what} never leaves it` : `${ws.slug} is an area of its space: ${what} never leaves it. Move the thing to the space first`);
}

interface AreaRow {
  readonly id: string;
  readonly slug: string;
  readonly disabled_at: Date | null;
}

/** A person's area, live or archived; none when it was never turned on. */
export async function areaOf(db: Db, orgId: string, userId: string): Promise<AreaRow | undefined> {
  const held = await spaces(db, orgId);
  const own = new Set(held.rows.filter((w) => w.kind === 'personal' && w.owner_user_id === userId).map((w) => w.id));
  // A live one first.
  const areas = held.rows.filter((a) => a.area_of !== null && own.has(a.area_of)).sort((a, b) => Number(a.disabled_at !== null) - Number(b.disabled_at !== null));
  const a = areas[0];
  return a ? { id: a.id, slug: a.slug, disabled_at: a.disabled_at } : undefined;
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
  readonly owner_user_id: string | null;
  readonly steward_user_id: string | null;
}

/** A thing that moves: how a refusal names it, and the document it is, which may carry a sensitive mark. */
export interface Moved {
  readonly label: string;
  readonly document?: string | undefined;
}

/** Who moves a thing, and why: a move out of a space's area, or into its Everyone area, keeps both (VAN-2033 points 7 and 11), and a move into one that protects names what it is (VAN-2040). */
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
  | { readonly way: 'in'; readonly areaId: string; readonly area: string; readonly what: string; readonly as: string }
  | { readonly way: 'wider'; readonly areaId: string; readonly area: string; readonly what: string; readonly from: string; readonly why: string | null };

/** What a move reads of the workspace a thing goes into. */
export type Entering = Leveled & AreaShape & { readonly id: string; readonly slug: string; readonly area_name: string | null };

/**
 * Judges a move across workspaces. Into an area of a space (VAN-2040), the thing names one of the
 * kinds the area's definition holds, or the move is refused with the definition, so the mover judges
 * again: a thing stays in its space unless it surely must be hidden. Out, a move never lowers a
 * thing's level (VAN-2015) but one way: a person takes what is theirs out of their own area, and a
 * space's area's steward takes a thing out of it, saying why; each in their own session, never a
 * background run (VAN-2023, VAN-2033). Into an Everyone area, `widens` judges it. Answers the
 * crossing for the caller to audit.
 */
export async function mayGo(db: Db, orgId: string, actor: Mover, moved: Moved, from: Leaving, to: Entering): Promise<AreaCrossing | undefined> {
  const what = moved.label;
  if (everyoneArea(to) && from.id !== to.id) return widens(db, actor, moved, from, to);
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

/**
 * A move into a space's Everyone area (VAN-2033 point 11) lets the whole organization read the
 * thing, so it may lower its level, and its author makes it on purpose: in their own session, saying
 * why. A thing from a restricted place, or one that carries a sensitive mark, never goes in, whoever
 * carries it.
 */
async function widens(db: Db, actor: Mover, moved: Moved, from: Leaving, to: Entering): Promise<AreaCrossing> {
  const what = moved.label;
  if (from.level === RESTRICTED) throw forbidden(`${what} sits in ${from.slug}, which is restricted, and the whole organization reads ${to.slug}: nothing goes from one to the other (VAN-2033). Where it holds nothing to protect, take it out to an open space first`);
  const marked = await markedSensitive(db, from.id, moved.document);
  if (marked) throw forbidden(`${what} never goes into ${to.slug}, which the whole organization reads: ${marked} is marked sensitive (VAN-2012)`);
  const why = actor.why?.trim() || null;
  if (!actor.carried) {
    if (!actor.inSession) throw forbidden(`a move into ${to.slug} lets the whole organization read ${what}: an author makes it on purpose, in their own session, never a background run`);
    if (!why) throw badRequest(`say why the whole organization should read ${what} (why): a move into ${to.slug} is kept with who and why`);
  }
  return { way: 'wider', areaId: to.id, area: to.slug, what, from: from.slug, why };
}

/** What a thing written straight into a workspace says of itself: the kind it is, unless the hub carries it. */
export type Placer = Pick<Mover, 'as' | 'carried'>;

/**
 * Judges a new thing written straight into a workspace, as mayGo judges a move (VAN-2040): into an
 * area of a space it names one of the kinds the area holds, or it is refused with the definition. An
 * Everyone area asks nothing of a new thing: nobody could read it before, so nothing is widened.
 * Answers the crossing for the caller to audit once the thing is made.
 */
export async function mayPlace(db: Db, orgId: string, placer: Placer, what: string, workspaceId: string): Promise<AreaCrossing | undefined> {
  if (placer.carried) return undefined;
  const to = await workspaceById(db, workspaceId);
  return to && spaceArea(to) && !everyoneArea(to) ? { way: 'in', areaId: to.id, area: to.slug, what, as: await kindIn(db, orgId, placer, what, to) } : undefined;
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
export async function crossing(db: Db, orgId: string, mover: Mover, moved: Moved, fromId: string, toId: string): Promise<AreaCrossing | undefined> {
  if (fromId === toId) return undefined;
  const [from, to] = await Promise.all([workspaceById(db, fromId), workspaceById(db, toId)]);
  return from && to ? mayGo(db, orgId, mover, moved, from, to) : undefined;
}

/** Keeps a move out of an area, with who and why (VAN-2033 point 7), or into a space's area, with the kind it named (VAN-2040), or into its Everyone area, with who and why (point 11), in the audit log. */
export async function auditCrossing(db: Db, log: Logger, actor: { readonly orgId: string; readonly who: string; readonly surface: Principal['surface'] }, crossed: AreaCrossing | undefined, to: string): Promise<void> {
  if (!crossed) return;
  const { area, what } = crossed;
  const details = crossed.way === 'out' ? { area, what, to, why: crossed.why } : crossed.way === 'in' ? { area, what, as: crossed.as } : { area, what, from: crossed.from, why: crossed.why };
  await audit(db, log, { orgId: actor.orgId, who: actor.who, what: crossed.way === 'out' ? 'area.out' : 'area.in', surface: actor.surface, target: `workspace:${crossed.areaId}`, details });
}

/** The refusal for sharing an area or handing it over: a person's own opens only to its person; a space's clears people through its space (VAN-2033 point 3). */
export function alone(ws: AreaShape & Leveled & { readonly slug: string }): void {
  if (!ws.area_of) return;
  if (personalArea(ws)) throw forbidden(`${ws.slug} is a restricted area: it opens only to its person, and is never shared or handed over`);
  if (everyoneArea(ws)) throw forbidden(`${ws.slug} is its space's ${EVERYONE} area: the whole organization reads it and the space's authors write it, so it takes no grant of its own, and it is never handed over`);
  throw forbidden(`${ws.slug} is an area of its space: its space's owner clears people for it with vantage_workspaces action area, and it is never handed over`);
}
