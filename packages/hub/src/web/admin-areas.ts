/**
 * Restricted areas in the Control room (VAN-2039): every area that
 * protects, in every space, and every person's own restricted area, for a
 * Platform admin alone. A line names the area, where it sits, its steward,
 * who it clears, and how much it holds; never a title of what it holds.
 * Open takes the admin into it, read only (areas/open.ts). One area's page
 * lists who it clears and changes them through the area's own route.
 * A restricted team space that is not an area yet offers its fold on its
 * own page (VAN-2033 point 9): the admin previews it, then applies it.
 */
import type { Db } from '../db/db.ts';
import { RESTRICTED } from '../authz.ts';
import { areaNames } from '../areas/space-area.ts';
import { diskByWorkspace } from './admin-data.ts';
import { bytes } from './admin-view.ts';
import { plural, when } from './library.ts';

/** One restricted area, as a line of the Spaces room or of its space's page. */
export interface AreaLine {
  readonly slug: string;
  readonly name: string;
  /** The area's page in the Control room. */
  readonly href: string;
  /** Opens it to the admin's session, then shows it. */
  readonly open: string;
  /** Where it sits: its space, with that space's page, or its person. */
  readonly of: { readonly label: string; readonly href?: string };
  readonly steward?: string;
  readonly cleared: number;
  readonly holds: string;
  readonly bytes: string;
  readonly changed: string;
}

/** One area's page. */
export interface AdminAreaModel extends AreaLine {
  /** Each person or group it clears; a person's own area clears its person alone. */
  readonly people: readonly { readonly who: string; readonly role: 'author' | 'viewer'; readonly steward: boolean }[];
  /** The route that clears people and names the steward, for a space's area; a person's own area has none. */
  readonly set?: string;
  /** The steward's email, which that route names them by. */
  readonly stewardEmail?: string;
}

interface Row {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly area_name: string | null;
  readonly person: string | null;
  readonly space_slug: string;
  readonly space_name: string;
  readonly steward: string | null;
  readonly steward_email: string | null;
  readonly cleared: number;
  readonly docs: number;
  readonly items: number;
  readonly changed: Date | null;
}

const ROWS = `select a.id, a.slug, a.name, a.area_name, coalesce(o.display_name, o.email, o.subject) as person,
                    s.slug as space_slug, s.name as space_name, coalesce(st.display_name, st.email, st.subject) as steward, st.email as steward_email,
                    (select count(*) from grants g where g.workspace_id = a.id)::int as cleared,
                    (select count(*) from documents d where d.workspace_id = a.id and not exists (select 1 from item_kinds k where k.document_id = d.id))::int as docs,
                    (select count(*) from items i where i.workspace_id = a.id)::int as items,
                    (select max(d.updated_at) from documents d where d.workspace_id = a.id) as changed
               from workspaces a
               join workspaces s on s.id = a.area_of
               left join users o on o.id = a.owner_user_id
               left join users st on st.id = a.steward_user_id
              where a.org_id = $1 and a.kind = 'area' and a.level = $2 and a.disabled_at is null`;

function line(r: Row, disk: number, now: number): AreaLine {
  const slug = encodeURIComponent(r.slug);
  const held = [r.docs ? plural(r.docs, 'doc') : '', r.items ? plural(r.items, 'item') : ''].filter(Boolean).join(', ');
  return {
    slug: r.slug,
    name: r.area_name ?? r.name,
    href: `/admin/a/${slug}`,
    open: `/admin/a/${slug}/open`,
    of: r.person ? { label: `${r.person}'s own` } : { label: `in ${r.space_name}`, href: `/admin/w/${encodeURIComponent(r.space_slug)}` },
    ...(r.steward ? { steward: r.steward } : {}),
    cleared: r.person ? 1 : r.cleared,
    holds: held || 'Nothing yet',
    bytes: bytes(disk),
    changed: r.changed ? when(r.changed, now) : 'Never',
  };
}

async function sizes(db: Db, orgId: string): Promise<Map<string, number>> {
  const disk = await diskByWorkspace(db, orgId);
  return new Map([...disk].map(([id, d]) => [id, Object.values(d).reduce((s, n) => s + n, 0)]));
}

/** Every restricted area of the organization, or of one space, by space then name. Only a Platform admin's page asks. */
export async function restrictedAreas(db: Db, orgId: string, spaceId?: string, now = Date.now()): Promise<AreaLine[]> {
  const [rows, disk] = await Promise.all([
    db.query<Row>(`${ROWS}${spaceId ? ' and a.area_of = $3' : ''} order by lower(s.name), lower(coalesce(a.area_name, a.name))`, spaceId ? [orgId, RESTRICTED, spaceId] : [orgId, RESTRICTED]),
    sizes(db, orgId),
  ]);
  return rows.map((r) => line(r, disk.get(r.id) ?? 0, now));
}

/** One restricted area's page; undefined when no live restricted area has the slug. */
export async function adminArea(db: Db, orgId: string, slug: string, now = Date.now()): Promise<AdminAreaModel | undefined> {
  const r = (await db.query<Row>(`${ROWS} and a.slug = $3`, [orgId, RESTRICTED, slug]))[0];
  if (!r) return undefined;
  const [disk, people] = await Promise.all([
    sizes(db, orgId),
    db.query<{ who: string; role: 'author' | 'viewer'; steward: boolean }>(
      `select coalesce(u.display_name, u.email, t.name, g.subject_id) as who, g.role, (g.subject_kind = 'user' and g.subject_id = a.steward_user_id) as steward
         from grants g join workspaces a on a.id = g.workspace_id
         left join users u on g.subject_kind = 'user' and u.id = g.subject_id
         left join teams t on g.subject_kind = 'team' and t.id = g.subject_id
        where a.id = $1 order by steward desc, lower(coalesce(u.display_name, u.email, t.name, g.subject_id))`,
      [r.id],
    ),
  ]);
  const base = line(r, disk.get(r.id) ?? 0, now);
  return {
    ...base,
    people: r.person ? [{ who: r.person, role: 'author', steward: false }] : people,
    ...(r.steward_email ? { stewardEmail: r.steward_email } : {}),
    ...(r.person || !r.area_name ? {} : { set: `/api/v1/workspaces/${encodeURIComponent(r.space_slug)}/areas/${encodeURIComponent(r.area_name)}` }),
  };
}

/** The fold a restricted twin space's page offers: where it may go, the space its name says it twins, and the areas it may become. */
export interface FoldOffer {
  /** The fold route; it answers what it did, or with dryRun what it would do. */
  readonly url: string;
  readonly into: readonly { readonly slug: string; readonly name: string }[];
  readonly pick?: string;
  readonly areas: readonly string[];
}

/** The fold offer for a space, or undefined when it is not a restricted team space that could fold. Only a Platform admin's page asks. */
export async function foldOffer(db: Db, orgId: string, workspaceId: string): Promise<FoldOffer | undefined> {
  const [twin] = await db.query<{ slug: string; name: string }>("select slug, name from workspaces where id = $1 and kind = 'team' and level = $2 and area_of is null and sister_id is null and disabled_at is null", [workspaceId, RESTRICTED]);
  if (!twin) return undefined;
  const [into, areas] = await Promise.all([
    db.query<{ slug: string; name: string }>("select slug, name from workspaces where org_id = $1 and kind = 'team' and id <> $2 and coalesce(level, 'internal') <> $3 and disabled_at is null order by lower(name)", [orgId, workspaceId, RESTRICTED]),
    areaNames(db, orgId),
  ]);
  const bare = (x: string) => x.toLowerCase().replace(/[\s-]*restricted$/, '');
  const pick = into.find((w) => w.slug === bare(twin.slug) || w.name.toLowerCase() === bare(twin.name))?.slug;
  return { url: `/api/v1/workspaces/${encodeURIComponent(twin.slug)}/fold`, into, ...(pick ? { pick } : {}), areas };
}
