/**
 * A space's areas (VAN-2033). A team's or a program's space keeps what it
 * protects in an area named for what it protects (Legal, Security, or a
 * name from the estate's own list). An area is a workspace of kind `area` tied to
 * its space by `area_of`: the one workspace check decides who opens it, so
 * no way out of the hub needs a filter of its own.
 *
 * The space's owner or a Platform admin adds an area and clears people and
 * groups for it; being a member of the space clears nobody. Each area has a
 * steward, the space's owner unless another cleared person is named, and
 * only the steward moves a thing out (`mayGo` in `area.ts`). An area is
 * removed once it is empty.
 *
 * One area is wider than its space (point 11): Everyone, which the whole
 * organization reads and the space's authors write. It clears nobody by
 * name and has no steward, and the estate's list of names never holds it:
 * any space's owner may open one.
 */
import { isFilerRole } from '../filers.ts';
import { slug as slugOf } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { audit } from '../audit.ts';
import { randomId } from '../crypto.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { accessibleWorkspaces, isWorkspaceOwner, RESTRICTED, requireWorkspace, type WorkspaceRow } from '../authz.ts';
import { userByEmail } from '../library/invites.ts';
import { setOrgSetting } from '../org-settings.ts';
import { overrides } from '../roles.ts';
import { setRole, setRoster, type Member, type MembersAnswer } from '../workspace-members.ts';
import { AREA_NAME, EVERYONE } from './words.ts';
import { everyoneArea } from './area.ts';
import { areaDefinitions, definitionText, DEFINITIONS_KEY, type AreaDefinition } from './definitions.ts';

/** Whether a name asks for the area the whole organization reads. */
const isEveryone = (name: string): boolean => name.trim().toLowerCase() === EVERYONE.toLowerCase();

/** The names a space's owner picks an area's from: the estate's definitions, else Legal and Security. */
export async function areaNames(db: Db, orgId: string): Promise<readonly string[]> {
  return (await areaDefinitions(db, orgId)).map((d) => d.name);
}

/**
 * Sets the estate's area definitions (VAN-2040): a Platform admin only. A name says what an area
 * protects, never a subject or a team; a bare name is Legal's or Security's starting definition, or
 * holds nothing until it is defined.
 */
export async function setAreaNames(ctx: AppContext, p: Principal, given: readonly (string | AreaDefinition)[]): Promise<string> {
  if (!overrides(p)) throw forbidden("only a Platform admin sets the estate's area definitions");
  const defs = given.map((g) => (typeof g === 'string' ? g.trim() : g)).filter((g) => (typeof g === 'string' ? g.length > 0 : true));
  const names = defs.map((d) => (typeof d === 'string' ? d : d.name));
  if (!names.length) throw badRequest('name at least one area, such as Legal or Security');
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw badRequest('each area name once');
  if (names.some((n) => n.toLowerCase() === AREA_NAME.toLowerCase())) throw badRequest(`${AREA_NAME} is not an estate's to name: it is a person's own area`);
  if (names.some(isEveryone)) throw badRequest(`${EVERYONE} is not an estate's to define: it protects nothing, and any space's owner may open one`);
  const long = names.filter((n) => n.length > 40);
  if (long.length) throw badRequest(`an area's name is a word or two for what it protects; ${long.join(', ')} is too long`);
  await setOrgSetting(ctx.db, p.orgId, DEFINITIONS_KEY, defs);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'area.names', surface: p.surface, target: `org:${p.orgId}`, details: { names } });
  return (await areaDefinitions(ctx.db, p.orgId)).map(definitionText).join('\n');
}

/** An area of a space, as its owner reads it. */
export interface AreaLine {
  readonly slug: string;
  readonly name: string;
  readonly steward: string | null;
  readonly cleared: number;
  /** The whole organization reads it, and the space's authors write it (VAN-2033 point 11). */
  readonly everyone: boolean;
}

/** The live areas of a space, A to Z. */
export async function areasOf(db: Db, spaceId: string): Promise<AreaLine[]> {
  return db.query<AreaLine>(
    `select a.slug, a.area_name as name, coalesce(u.email, u.display_name) as steward,
            (select count(*)::int from grants g where g.workspace_id = a.id) as cleared, a.level = 'general' as everyone
       from workspaces a left join users u on u.id = a.steward_user_id
      where a.area_of = $1 and a.disabled_at is null and a.owner_user_id is null
      order by lower(a.area_name)`,
    [spaceId],
  );
}

/** An area with what it holds (VAN-2040), as an agent reads it before it moves a thing in. */
export type AreaSeen = AreaLine & { readonly definition: AreaDefinition | undefined };

/** The areas of a space the caller may know of, each with its definition: every one for its owner or a Platform admin, else the ones that clear them. */
export async function areasSeen(ctx: AppContext, p: Principal, spaceSlug: string): Promise<{ space: WorkspaceRow; areas: AreaSeen[]; definitions: readonly AreaDefinition[] }> {
  const space = await requireWorkspace(ctx.db, p, spaceSlug, 'viewer', { over: 'membership' });
  const [all, definitions] = await Promise.all([areasOf(ctx.db, space.id), areaDefinitions(ctx.db, p.orgId)]);
  const defined = all.map((a) => ({ ...a, definition: definitions.find((d) => d.name.toLowerCase() === a.name.toLowerCase()) }));
  if (isWorkspaceOwner(p, space)) return { space, areas: defined, definitions };
  const open = new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.slug));
  return { space, areas: defined.filter((a) => open.has(a.slug)), definitions };
}

/** What the space's owner asks of one area. */
export interface AreaInput {
  /** The area's name: one from the estate's list, or Everyone. */
  readonly name: string;
  /** The people and groups cleared for it, each with viewer or author. */
  readonly members?: readonly Member[] | undefined;
  /** With members: they are the whole list, and every other cleared person goes. */
  readonly replace?: boolean | undefined;
  /** The cleared person who moves things out, by email. */
  readonly steward?: string | undefined;
  /** Removes the area; only an empty one goes. */
  readonly remove?: boolean | undefined;
}

/** The space whose areas the caller sets: a team's or a program's, and the caller its owner or a Platform admin. */
async function ownedSpace(ctx: AppContext, p: Principal, slug: string): Promise<WorkspaceRow> {
  const space = await requireWorkspace(ctx.db, p, slug, 'viewer', { over: 'membership' });
  if (space.kind === 'area') throw badRequest(`${space.slug} is an area already; an area belongs to a space, and has none of its own`);
  if (space.kind === 'personal') throw badRequest(`${space.slug} is a personal space: a Platform admin turns on its person's own ${AREA_NAME} area in the admin console`);
  if (!isWorkspaceOwner(p, space)) throw forbidden(`only the owner of ${space.slug} or a Platform admin adds its areas and clears people for them`);
  return space;
}

export async function areaNamed(db: Db, spaceId: string, name: string): Promise<WorkspaceRow | undefined> {
  return maybe<WorkspaceRow>(db, 'select * from workspaces where area_of = $1 and lower(area_name) = lower($2) and disabled_at is null', [spaceId, name]);
}

/** A free slug for an area: its space's slug and its name. */
async function freeSlug(db: Db, orgId: string, base: string): Promise<string> {
  let slug = base;
  for (let i = 2; await maybe(db, 'select 1 as x from workspaces where org_id = $1 and slug = $2', [orgId, slug]); i++) slug = `${base}-${i}`;
  return slug;
}

/** Adds an area to a space, or changes who it clears and who stewards it, or removes it. Answers what it did. */
export async function areaAct(ctx: AppContext, p: Principal, spaceSlug: string, input: AreaInput): Promise<string> {
  const space = await ownedSpace(ctx, p, spaceSlug);
  const allowed = await areaNames(ctx.db, p.orgId);
  const wide = isEveryone(input.name);
  const name = wide ? EVERYONE : allowed.find((n) => n.toLowerCase() === input.name.trim().toLowerCase());
  let area = await areaNamed(ctx.db, space.id, input.name.trim());
  if (input.remove) {
    if (!area) throw notFound(`area ${input.name} of ${space.slug}`);
    return removeArea(ctx, p, space, area);
  }
  if (!area && !name) throw badRequest(`an area is named for what it protects, from this estate's list: ${allowed.join(', ')}; or ${EVERYONE}, which the whole organization reads. A subject or a team is a space of its own, never an area`);
  if (wide && (input.members?.length || input.replace || input.steward)) throw badRequest(`${EVERYONE} clears nobody by name and has no steward: the whole organization reads it, and the authors of ${space.slug} write it and move things in and out`);
  if (input.members?.some((m) => isFilerRole(m.role))) throw badRequest('an area clears people as viewer or author; a filer or a stakeholder files requests into a space and reads nothing in an area of it');
  const steward = input.steward ? await userByEmail(ctx.db, p.orgId, input.steward.trim().toLowerCase()) : undefined;
  if (input.steward && !steward) throw badRequest(`${input.steward} has not signed in here; a steward is a person the area clears`);
  const lines: string[] = [];
  if (!area) {
    area = await makeArea(ctx, p, space, name!, wide ? null : (steward?.id ?? space.owner_user_id ?? p.userId));
    lines.push(wide ? `opened ${area.area_name} in ${space.slug} as ${area.slug}: every signed-in person of the organization reads it, and the authors of ${space.slug} write it. It is empty until an author moves a thing in, saying why, or writes one there` : `added ${area.area_name} to ${space.slug} as ${area.slug}, which only the people it clears see`);
  } else if (steward) {
    await ctx.db.transaction(async (tx) => {
      await setRole(tx, area!, 'user', steward.id, 'author');
      await tx.query('update workspaces set steward_user_id = $2 where id = $1', [area!.id, steward.id]);
    });
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'area.steward', surface: p.surface, target: `workspace:${area.id}`, details: { steward: steward.id } });
    area = { ...area, steward_user_id: steward.id };
    lines.push(`${input.steward} stewards ${area.slug} now: only they move things out of it`);
  }
  if (input.members?.length || input.replace) {
    const r: MembersAnswer = await setRoster(ctx, p, area, input.members ?? [], input.replace === true, area.steward_user_id);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'area.clear', surface: p.surface, target: `workspace:${area.id}`, details: { granted: r.granted, invited: r.invited, removed: r.removed, replace: input.replace === true } });
    lines.push(`${area.slug}: cleared ${r.granted}${r.invited ? `, invited ${r.invited} who have not signed in yet` : ''}${r.removed ? `, took ${r.removed} off` : ''}${r.refused.length ? `; named no one: ${r.refused.join('; ')}` : ''}`);
  }
  if (!lines.length) lines.push(`${area.slug} is ${space.slug}'s ${area.area_name} area; nothing changed`);
  return lines.join('\n');
}

/** Makes an area: one that protects, with the steward it starts with; or with none the Everyone area, whose grants follow its space's (`everyone_area_sync`). */
export async function makeArea(ctx: AppContext, p: Pick<Principal, 'orgId' | 'userId' | 'surface'>, space: WorkspaceRow, name: string, stewardId: string | null): Promise<WorkspaceRow> {
  const id = randomId();
  const slug = await freeSlug(ctx.db, p.orgId, `${space.slug}-${slugOf(name)}`);
  await ctx.db.transaction(async (tx) => {
    await tx.query(
      "insert into workspaces (id, org_id, kind, name, slug, owner_user_id, level, area_of, area_name, steward_user_id) values ($1, $2, 'area', $3, $4, null, $5, $6, $7, $8)",
      [id, p.orgId, `${space.name} (${name})`, slug, stewardId ? RESTRICTED : 'general', space.id, name, stewardId],
    );
    if (stewardId) await setRole(tx, { id, org_id: p.orgId, kind: 'area', owner_user_id: null }, 'user', stewardId, 'author');
    await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: 'area.add', surface: p.surface, target: `workspace:${id}`, details: { space: space.id, name, slug, steward: stewardId } });
  });
  ctx.log.info('area.added', { workspaceId: id, space: space.id, name });
  return (await maybe<WorkspaceRow>(ctx.db, 'select * from workspaces where id = $1', [id]))!;
}

/** What an area still holds, by kind of thing. */
async function holding(db: Db, areaId: string): Promise<string[]> {
  const [row] = await db.query<{ documents: number; registries: number; items: number }>(
    `select (select count(*)::int from documents where workspace_id = $1) as documents,
            (select count(*)::int from decision_registries where workspace_id = $1) as registries,
            (select count(*)::int from item_rows where workspace_id = $1 and discarded is null) as items`,
    [areaId],
  );
  return Object.entries(row ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${n === 1 ? k.replace(/ies$/, 'y').replace(/s$/, '') : k}`);
}

/** Removes an empty area: its steward moves its last thing out first (VAN-2033). */
async function removeArea(ctx: AppContext, p: Principal, space: WorkspaceRow, area: WorkspaceRow): Promise<string> {
  const left = await holding(ctx.db, area.id);
  if (left.length) throw badRequest(`${area.slug} still holds ${left.join(', ')}; ${everyoneArea(area) ? `an author of ${space.slug}` : 'its steward'} moves each out first, then the area goes`);
  await ctx.db.query('update workspaces set disabled_at = now(), purge_after = now() where id = $1', [area.id]);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'area.remove', surface: p.surface, target: `workspace:${area.id}`, details: { space: space.id, name: area.area_name } });
  ctx.log.info('area.removed', { workspaceId: area.id, space: space.id });
  return `removed ${area.slug}, ${space.slug}'s ${area.area_name} area`;
}
