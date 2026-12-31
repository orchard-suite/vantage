/**
 * Bundles (VAN-3049): a chosen set of things shared with an audience, each
 * member read live where it lives. A bundle is a thing (VAN-3045), so its
 * id never changes and a link to it by id always works.
 */
import { staysIn } from '../areas/area.ts';
import { overrides } from '../roles.ts';
import { kindNamed } from '../tracking/kinds.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { requireWorkspace } from '../authz.ts';
import { FOLDER_SEP, folderPaths, foldersOf } from '../documents/folders.ts';
import { documentBySlug } from '../documents/repo.ts';
import { thingAt } from '../identity/things.ts';
import { DASHBOARDS, DASHBOARD_SLUG, OVERVIEW } from '../dashboards/model.ts';
import { workspaceById } from '../workspace-by-id.ts';

export const MEMBER_KINDS = ['workspace', 'folder', 'document', 'page', 'bundle', 'query', 'dashboard'] as const;
export type MemberKind = (typeof MEMBER_KINDS)[number];

export type Person = { readonly kind: 'user' | 'team'; readonly id: string };
export type Audience = Person | { readonly kind: 'scope'; readonly id: string } | { readonly kind: 'org' } | { readonly kind: 'public' };

export interface BundleRow {
  readonly id: string;
  readonly org_id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly summary: string;
  readonly stewards: Person[];
  readonly audience: Audience[];
  /** The Library lists it to the organization, to browse and ask to read. */
  readonly listed: boolean;
  readonly created_by: string;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface MemberRow {
  readonly bundle_id: string;
  readonly kind: MemberKind;
  readonly target: string;
  /** Where it lives; none for a bundle or a query. A dashboard is held by its slug here (VAN-5079). */
  readonly workspace_id: string | null;
  readonly position: number;
}

/** A member as a person names it: an address, a folder in a workspace, another bundle, or an item query. */
export interface MemberName {
  /** `workspace`, `workspace/document`, `workspace/document/pages/x.md`, or a dashboard, `workspace/dashboards/<slug>`. */
  readonly address?: string | undefined;
  /** With a workspace as address: a folder's path, `Plans / 2027`. */
  readonly folder?: string | undefined;
  /** Another bundle, by its slug. */
  readonly bundle?: string | undefined;
  /** An item query (VAN-3042), naming its kinds: `kind: SW state: done`. */
  readonly query?: string | undefined;
}

export const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

export async function bundleBySlug(db: Db, orgId: string, slug: string): Promise<BundleRow | undefined> {
  return maybe<BundleRow>(db, 'select * from bundles where org_id = $1 and slug = $2', [orgId, slug]);
}

export async function bundleById(db: Db, id: string): Promise<BundleRow | undefined> {
  return maybe<BundleRow>(db, 'select * from bundles where id = $1', [id]);
}

export async function membersOf(db: Db, bundleId: string): Promise<MemberRow[]> {
  return db.query<MemberRow>('select bundle_id, kind, target, workspace_id, position from bundle_members where bundle_id = $1 order by position, kind, target', [bundleId]);
}

/** Whether a person stewards a bundle: by name, by team, or as a Platform admin. */
export function stewards(b: Pick<BundleRow, 'stewards'>, p: Pick<Principal, 'userId' | 'teamIds' | 'system'>): boolean {
  return overrides(p) || b.stewards.some((s) => (s.kind === 'user' && s.id === p.userId) || (s.kind === 'team' && p.teamIds.includes(s.id)));
}

/** The bundles a reader reads: those whose audience names them and those they hold. */
export async function readableBundles(db: Db, p: Pick<Principal, 'userId' | 'teamIds'>): Promise<Set<string>> {
  return new Set((await db.query<{ id: string }>('select id from bundles_of($1, $2::text[])', [p.userId, [...p.teamIds]])).map((r) => r.id));
}

/** The bundles a reader reads, by name, each with its line for agents. */
export async function bundlesRead(db: Db, p: Pick<Principal, 'userId' | 'teamIds'>): Promise<Pick<BundleRow, 'slug' | 'name' | 'summary'>[]> {
  return db.query('select slug, name, summary from bundles where id in (select id from bundles_of($1, $2::text[])) order by name', [p.userId, [...p.teamIds]]);
}

/** The workspaces where a bundle the reader joined, or one it holds, holds something: where their search and home reach. A dashboard opens nothing else of its space, so it reaches none. */
export async function joinedWorkspaceIds(db: Db, p: Pick<Principal, 'userId' | 'teamIds'>): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `with recursive j(id, d) as (
       select bp.bundle_id, 0 from bundle_people bp where bp.user_id = $1 and bp.kind = 'joined' and bp.bundle_id in (select id from bundles_of($1, $2::text[]))
       union select m.target, j.d + 1 from bundle_members m join j on m.bundle_id = j.id where m.kind = 'bundle' and j.d < 16
     )
     select distinct m.workspace_id as id from bundle_members m where m.bundle_id in (select id from j) and m.workspace_id is not null and m.kind <> 'dashboard'`,
    [p.userId, [...p.teamIds]],
  );
  return rows.map((r) => r.id);
}

/**
 * Resolves a member a person names, and checks they may add it: only an
 * author of the member's workspace may share it (VAN-3049), and only a
 * steward of another bundle may put it in this one.
 */
export async function resolveMember(ctx: AppContext, p: Principal, name: MemberName): Promise<Omit<MemberRow, 'bundle_id' | 'position'>> {
  const given = [name.address, name.bundle, name.query].filter((x) => x !== undefined).length;
  if (given !== 1) throw badRequest('a member is one of: address (with folder for a folder), bundle, or query');
  if (name.bundle !== undefined) {
    const other = await bundleBySlug(ctx.db, p.orgId, name.bundle);
    if (!other) throw notFound(`bundle ${name.bundle}`);
    if (!stewards(other, p)) throw forbidden(`only a steward of ${other.slug} puts it in another bundle`);
    return { kind: 'bundle', target: other.id, workspace_id: null };
  }
  if (name.query !== undefined) return { kind: 'query', target: await checkedQuery(ctx, p, name.query), workspace_id: null };
  const parts = name.address!.split('/').filter(Boolean);
  const ws = await requireWorkspace(ctx.db, p, parts[0] ?? '', 'author');
  staysIn(ws, 'a member of a bundle');
  if (name.folder !== undefined) {
    if (parts.length > 1) throw badRequest('a folder is named by its space (address) and its path (folder) alone');
    const want = name.folder.split(FOLDER_SEP.trim()).map((s) => s.trim().toLowerCase()).join('/');
    for (const [id, names] of folderPaths(await foldersOf(ctx.db, ws.id))) if (names.map((s) => s.toLowerCase()).join('/') === want) return { kind: 'folder', target: id, workspace_id: ws.id };
    throw notFound(`folder ${name.folder} in ${ws.slug}`);
  }
  if (parts.length === 1) return { kind: 'workspace', target: ws.id, workspace_id: ws.id };
  if (parts[1] === DASHBOARDS && parts.length === 3) {
    // A space's Overview is there before its owner saves it; any other dashboard is there once made (VAN-5079).
    const slug = parts[2]!;
    const made = DASHBOARD_SLUG.test(slug) && (slug === OVERVIEW || (await ctx.db.query('select 1 from dashboards where workspace_id = $1 and slug = $2', [ws.id, slug])).length > 0);
    if (!made) throw notFound(`dashboard ${ws.slug}/${DASHBOARDS}/${slug}`);
    return { kind: 'dashboard', target: slug, workspace_id: ws.id };
  }
  const doc = await documentBySlug(ctx.db, ws.id, parts[1]!);
  if (!doc) throw notFound(`document ${parts[0]}/${parts[1]}`);
  if (parts.length === 2) return { kind: 'document', target: doc.id, workspace_id: ws.id };
  const path = parts.slice(2).join('/');
  const page = await thingAt(ctx.db, p.orgId, ['page'], doc.id, path);
  if (!page || page.thing.deleted_at) throw notFound(`page ${parts[0]}/${parts[1]}/${path}`);
  return { kind: 'page', target: page.thing.id, workspace_id: ws.id };
}

/** An item query names the kinds it reads, and its maker authors the workspace of each. */
async function checkedQuery(ctx: AppContext, p: Principal, text: string): Promise<string> {
  const kinds = [...text.matchAll(/\bkind:\s*([A-Za-z0-9][A-Za-z0-9/-]*(?:,[A-Za-z0-9][A-Za-z0-9/-]*)*)/g)].flatMap((m) => m[1]!.split(','));
  if (!kinds.length) throw badRequest('a query member names its kinds (kind: SW), so the bundle shares only what its stewards could');
  for (const prefix of kinds) {
    const named = await kindNamed(ctx.db, p.orgId, prefix);
    const row = named ? await workspaceById(ctx.db, named.workspace_id) : undefined;
    if (!row) throw notFound(`kind ${prefix}`);
    await requireWorkspace(ctx.db, p, row.slug, 'author');
  }
  return text.trim();
}

export interface BundleInput {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly summary: string;
  readonly stewards: Person[];
  readonly audience: Audience[];
  readonly listed: boolean;
}

/** Whether the Library lists a bundle to anyone in the organization: it says so, or its audience is everyone. */
export const listedInLibrary = (b: Pick<BundleRow, 'audience' | 'listed'>): boolean => b.listed || b.audience.some((x) => x.kind === 'org' || x.kind === 'public');

/** Makes a bundle or replaces one, as one act; its maker is always a steward of a new one. */
export async function saveBundle(ctx: AppContext, p: Principal, existing: BundleRow | undefined, input: BundleInput): Promise<BundleRow> {
  if (!SLUG.test(input.slug)) throw badRequest(`${input.slug} is not a slug: lowercase letters, digits, and -`);
  const id = existing?.id ?? randomId();
  const stewardsOf = existing ? input.stewards : dedupe([{ kind: 'user', id: p.userId }, ...input.stewards]);
  if (!stewardsOf.length) throw badRequest('a bundle keeps at least one steward');
  await ctx.db.transaction(async (tx) => {
    if (existing) {
      await tx.query('update bundles set slug = $2, name = $3, description = $4, summary = $5, stewards = $6, audience = $7, listed = $8, updated_at = now() where id = $1', [id, input.slug, input.name, input.description, input.summary, JSON.stringify(stewardsOf), JSON.stringify(input.audience), input.listed]);
      if (existing.slug !== input.slug) await tx.query("update things set name = $2 where id = $1 and kind = 'bundle'", [id, input.slug]);
    } else {
      await tx.query('insert into bundles (id, org_id, slug, name, description, summary, stewards, audience, listed, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [id, p.orgId, input.slug, input.name, input.description, input.summary, JSON.stringify(stewardsOf), JSON.stringify(input.audience), input.listed, p.userId]);
      await tx.query("insert into things (id, org_id, kind, home_id, name) values ($1, $2, 'bundle', $2, $3)", [id, p.orgId, input.slug]);
    }
    await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: existing ? 'bundle.update' : 'bundle.create', surface: p.surface, target: `bundle:${id}`, details: { slug: input.slug, audience: input.audience.map((a) => a.kind) } });
  });
  return (await bundleBySlug(ctx.db, p.orgId, input.slug))!;
}

/** Adds members, each already checked, after those it holds; one it holds already stays where it is. */
export async function addMembers(ctx: AppContext, p: Principal, b: BundleRow, members: readonly Omit<MemberRow, 'bundle_id' | 'position'>[]): Promise<number> {
  return ctx.db.transaction(async (tx) => {
    let position = (await tx.query<{ n: number }>('select coalesce(max(position), -1)::int + 1 as n from bundle_members where bundle_id = $1', [b.id]))[0]!.n;
    let added = 0;
    for (const m of members) {
      if (m.kind === 'bundle' && (m.target === b.id || (await holds(tx, m.target, b.id)))) throw badRequest('a bundle cannot hold itself, at any depth');
      added += (await tx.query('insert into bundle_members (bundle_id, kind, target, workspace_id, position, added_by) values ($1, $2, $3, $4, $5, $6) on conflict do nothing returning target', [b.id, m.kind, m.target, m.workspace_id, position++, p.userId])).length;
    }
    await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: 'bundle.add', surface: p.surface, target: `bundle:${b.id}`, details: { added } });
    return added;
  });
}

/** Whether one bundle holds another, at any depth. */
async function holds(db: Db, outer: string, inner: string): Promise<boolean> {
  const rows = await db.query<{ x: number }>(
    `with recursive h(id, d) as (select $1::text, 0 union select m.target, h.d + 1 from bundle_members m join h on m.bundle_id = h.id where m.kind = 'bundle' and h.d < 16)
     select 1 as x from h where id = $2 limit 1`,
    [outer, inner],
  );
  return rows.length > 0;
}

/** Takes members out; a steward's act, and it takes effect at once. */
export async function removeMembers(ctx: AppContext, p: Principal, b: BundleRow, members: readonly Pick<MemberRow, 'kind' | 'target'>[]): Promise<number> {
  return ctx.db.transaction(async (tx) => {
    let removed = 0;
    for (const m of members) removed += (await tx.query('delete from bundle_members where bundle_id = $1 and kind = $2 and target = $3 returning target', [b.id, m.kind, m.target])).length;
    await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: 'bundle.remove', surface: p.surface, target: `bundle:${b.id}`, details: { removed } });
    return removed;
  });
}

function dedupe(people: readonly Person[]): Person[] {
  const seen = new Set<string>();
  return people.filter((x) => !seen.has(`${x.kind}:${x.id}`) && Boolean(seen.add(`${x.kind}:${x.id}`)));
}
