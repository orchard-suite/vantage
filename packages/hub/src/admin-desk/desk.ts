/**
 * Vantage's own service desk (VAN-3225). The hub makes each organization
 * one team space for the care of Vantage itself, with a request list
 * anyone may ask in. It is an ordinary space once it is made, and is never
 * made twice: one that was deleted stays so. Its managers are the Platform
 * admins, and follow that role; whoever is added by hand stays.
 *
 * A setting names the space that takes what people report. It starts as
 * this one, and an admin may name any other that the whole organization
 * may ask.
 */
import type { AppContext } from '../context.ts';
import { randomId } from '../crypto.ts';
import { maybe, type Db } from '../db/db.ts';
import { openDoor } from '../filers.ts';
import { badRequest } from '../http.ts';
import { queueRules } from '../jobs/rule-queue.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';
import { HOMES } from '../proving/org.ts';
import { queueLists, REQUEST_LIST } from '../tracking/projects.ts';
import { registerBuiltin } from '../tracking/register.ts';

const KEY = 'admin_desk';
export const ADMIN_DESK = 'Vantage Administration';
const SLUG = 'vantage-administration';
/** What a member list says of a grant that follows the role. */
const VIA = 'Platform admin';

interface Kept {
  /** The space the hub made, by id, kept when the space is gone. */
  readonly made?: string;
  /** The space an admin named in its place, by id. */
  readonly to?: string;
}

const keptOf = (v: unknown): Kept => (v && typeof v === 'object' ? (v as Kept) : {});

/** Makes the organization's desk where none was ever made and somebody is there to run it, and answers its space's id. */
export async function makeAdminDesk(ctx: Pick<AppContext, 'db' | 'log'>, orgId: string): Promise<string | undefined> {
  return ctx.db.transaction(async (tx) => {
    // Two workers that start at once take the organization in turn, so it gets one desk.
    const org = await maybe<{ desk: unknown }>(tx, `select settings -> '${KEY}' as desk from orgs where id = $1 for update`, [orgId]);
    const kept = keptOf(org?.desk);
    if (!org || kept.made) return kept.made;
    if (!(await maybe(tx, `select 1 as x from users u where u.org_id = $1 and ${ADMIN} limit 1`, [orgId]))) return undefined;
    const taken = new Set((await tx.query<{ slug: string }>('select slug from workspaces where org_id = $1 and starts_with(slug, $2)', [orgId, SLUG])).map((w) => w.slug));
    let slug = SLUG;
    for (let n = 2; taken.has(slug); n += 1) slug = `${SLUG}-${n}`;
    const id = randomId();
    await tx.query("insert into workspaces (id, org_id, kind, name, slug) values ($1, $2, 'team', $3, $4)", [id, orgId, ADMIN_DESK, slug]);
    await queueRules(tx, orgId, id);
    await queueLists(tx, orgId, id);
    await registerBuiltin(tx, { id, org_id: orgId, slug }, 'request', 'requests', REQUEST_LIST);
    await openDoor(tx, orgId, id);
    await setOrgSetting(tx, orgId, KEY, { ...kept, made: id });
    await standAdmins(tx, orgId, id);
    ctx.log.info('admin-desk.made', { orgId, workspaceId: id, slug });
    return id;
  });
}

/** Makes each organization's desk, and puts its admins on it, as the worker starts. */
export async function adminDesks(ctx: AppContext): Promise<void> {
  for (const org of await ctx.db.query<{ id: string }>(HOMES)) {
    await makeAdminDesk(ctx, org.id);
    await followAdmins(ctx.db, org.id);
  }
}

/** SQL for whether the person `u` is a Platform admin in service. */
const ADMIN = "u.system_role = 'platform' and u.disabled_at is null and u.merged_into is null";

/** Puts the Platform admins on the desk the hub made, and takes off whoever was there for the role alone and holds it no more. */
export async function followAdmins(db: Db, orgId: string): Promise<void> {
  const { made } = keptOf((await maybe<{ desk: unknown }>(db, `select settings -> '${KEY}' as desk from orgs where id = $1`, [orgId]))?.desk);
  if (made && (await maybe(db, 'select 1 as x from workspaces where id = $1 and org_id = $2', [made, orgId]))) await standAdmins(db, orgId, made);
}

async function standAdmins(db: Db, orgId: string, desk: string): Promise<void> {
  const ids = (await db.query<{ id: string }>(`select u.id from users u where u.org_id = $1 and ${ADMIN} order by u.id`, [orgId])).map((u) => u.id);
  for (const table of ['grants', 'desk_people'] as const) await db.query(`delete from ${table} where workspace_id = $1 and origin = 'role' and not (subject_id = any($2::text[]))`, [desk, ids]);
  for (const id of ids) {
    await db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id, origin, via) values ($1, $2, $3, 'author', 'user', $4, 'role', $5) on conflict (workspace_id, subject_kind, subject_id) do nothing", [randomId(), orgId, desk, id, VIA]);
    await db.query("insert into desk_people (id, org_id, workspace_id, subject_kind, subject_id, standing, origin) values ($1, $2, $3, 'user', $4, 'manager', 'role') on conflict (workspace_id, subject_kind, subject_id) do nothing", [randomId(), orgId, desk, id]);
  }
}

/** A space that can take reports: a shared one that keeps a request list the whole organization may ask in. */
export interface ReportPlace {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  /** Its request list, by address. */
  readonly kind: string;
}

export interface ReportsTo {
  /** Where a report goes now; none where no space can take one. */
  readonly to?: ReportPlace;
  /** Every space an admin may name, by name. */
  readonly places: readonly ReportPlace[];
}

/** Where what people report goes: the space an admin named while it can take one, else the desk the hub made. */
export async function reportsTo(db: Db, orgId: string): Promise<ReportsTo> {
  const [kept, places] = await Promise.all([
    orgSetting(db, orgId, KEY).then(keptOf),
    db.query<ReportPlace>(
      `select w.id, w.slug, w.name, k.address as kind from workspaces w join item_kinds k on k.workspace_id = w.id and k.root = 'request'
        where w.org_id = $1 and w.kind = 'team' and w.disabled_at is null and not w.read_only
          and not exists (select 1 from workspace_mirrors m where m.workspace_id = w.id and m.live)
          and exists (select 1 from filers f where f.workspace_id = w.id and f.subject_kind = 'org')
        order by w.name, w.slug`,
      [orgId],
    ),
  ]);
  const to = places.find((w) => w.id === kept.to) ?? places.find((w) => w.id === kept.made);
  return { places, ...(to ? { to } : {}) };
}

/** Names the space that takes reports, by its slug. */
export async function setReportsTo(db: Db, orgId: string, slug: string): Promise<ReportsTo> {
  const at = (await reportsTo(db, orgId)).places.find((w) => w.slug === slug);
  if (!at) throw badRequest(`${slug} cannot take what people report: name a shared space with a request list that the whole organization may ask in`);
  await setOrgSetting(db, orgId, KEY, { ...keptOf(await orgSetting(db, orgId, KEY)), to: at.id });
  return reportsTo(db, orgId);
}
