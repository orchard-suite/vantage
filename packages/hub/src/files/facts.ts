/**
 * What the hub knows of a file in a person's store (VAN-5028): its name,
 * where it lives in words a person says, and when it changed, read from
 * the store as the person. Never its text.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { fileAddress, fileIdOf, sitePath } from './address.ts';
import { asked, type Store } from './session.ts';
import { officeKind, type FileHome, type FileRow } from './file-model.ts';

/** An item as the store describes it, as far as the hub reads it. */
export interface DriveItem {
  readonly id?: string;
  readonly name?: string;
  readonly eTag?: string;
  readonly webUrl?: string;
  readonly size?: number;
  readonly lastModifiedDateTime?: string;
  readonly folder?: unknown;
  readonly deleted?: unknown;
  readonly root?: unknown;
  readonly parentReference?: { readonly id?: string; readonly driveId?: string; readonly driveType?: string; readonly siteId?: string; readonly path?: string; readonly name?: string };
}

/** What a read of one item asks the store for. */
export const SELECT = 'id,name,eTag,webUrl,size,lastModifiedDateTime,folder,parentReference';

/** The person's own drive, once the name list has learned it. */
export const ownDrive = async (db: Db, userId: string): Promise<string | undefined> => (await maybe<{ drive_id: string | null }>(db, 'select drive_id from drive_marks where user_id = $1', [userId]))?.drive_id ?? undefined;

const decoded = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** The path a store's link walks, in plain words. */
const walk = (link: string | undefined): string[] => (link ? (URL.parse(link)?.pathname.split('/').filter(Boolean).map(decoded) ?? []) : []);

/** The folder a file is in, by name; none at the top of its library. */
function folderOf(d: DriveItem): string {
  const path = d.parentReference?.path;
  if (path?.includes('root:')) return decoded(path.slice(path.indexOf('root:') + 5).split('/').filter(Boolean).at(-1) ?? '');
  // A link that walks to the file names each folder: a site, its library, then the folders.
  const steps = walk(d.webUrl);
  if (!d.name || steps.at(-1) !== d.name) return '';
  const top = /^(sites|teams|personal)$/.test(steps[0] ?? '') ? 3 : 1;
  return steps.length - 1 > top ? (steps.at(-2) ?? '') : '';
}

/** A site by the name its address gives it, until the store says its own. */
function siteOf(link: string | undefined): string {
  const steps = walk(link);
  return (/^(sites|teams)$/.test(steps[0] ?? '') ? steps[1] : undefined) ?? 'SharePoint';
}

/** An item as the hub's file; none for a folder, or what names no item. */
export function fileOf(d: DriveItem, own: string | undefined, sites: ReadonlyMap<string, string> = new Map(), mine = false): FileRow | undefined {
  if (!d.id || !d.name || d.folder) return undefined;
  const p = d.parentReference;
  const drive = p?.driveId;
  const yours = mine || !drive || drive === own;
  const personal = yours || p?.driveType === 'business' || p?.driveType === 'personal' || /-my\.sharepoint\.com$/i.test(URL.parse(d.webUrl ?? '')?.host ?? '');
  const home: FileHome = personal ? 'onedrive' : 'sharepoint';
  const place = yours ? 'Your OneDrive' : personal ? 'Shared with you' : ((p?.siteId ? sites.get(p.siteId) : undefined) ?? siteOf(d.webUrl));
  const id = fileIdOf(yours ? drive : own, drive, d.id);
  const kind = officeKind(d.name);
  const folder = folderOf(d);
  return {
    id,
    address: fileAddress(id),
    name: d.name,
    ...(kind ? { kind } : {}),
    home,
    place,
    ...(folder ? { folder } : {}),
    version: d.eTag ?? '',
    ...(d.lastModifiedDateTime ? { modified: d.lastModifiedDateTime } : {}),
    ...(d.size !== undefined ? { size: d.size } : {}),
    ...(d.webUrl ? { open: d.webUrl } : {}),
  };
}

/** The names of the sites these items live on, as the hub knows them, and the ones it does not asked of the store, a few at a time. */
export async function sitesFor(ctx: AppContext, p: Pick<Principal, 'orgId'>, store: Pick<Store, 'call'>, items: readonly DriveItem[]): Promise<Map<string, string>> {
  const ids = [...new Set(items.flatMap((d) => (d.parentReference?.siteId && d.parentReference.driveType !== 'business' && d.parentReference.driveType !== 'personal' ? [d.parentReference.siteId] : [])))];
  if (!ids.length) return new Map();
  const known = new Map((await ctx.db.query<{ site_id: string; name: string }>("select site_id, name from drive_sites where org_id = $1 and site_id = any($2::text[]) and read_at > now() - interval '30 days'", [p.orgId, ids])).map((r) => [r.site_id, r.name]));
  const missing = ids.filter((id) => !known.has(id)).slice(0, 8);
  await Promise.all(
    missing.map(async (id) => {
      const s = await asked<{ displayName?: string }>(store, { path: sitePath(id), query: { $select: 'displayName,webUrl' } }).catch(() => undefined);
      if (!s?.displayName) return;
      known.set(id, s.displayName);
      await ctx.db.query('insert into drive_sites (org_id, site_id, name) values ($1, $2, $3) on conflict (org_id, site_id) do update set name = excluded.name, read_at = now()', [p.orgId, id, s.displayName]);
    }),
  );
  return known;
}

/** Keeps the facts of files the person met here, as the store just said them; `opened` marks them opened now. */
export async function keepFiles(db: Db, p: Principal, files: readonly FileRow[], opened = false): Promise<void> {
  if (p.viewAs || !files.length) return;
  await db.query(
    `insert into person_files (org_id, user_id, file_id, name, home, place, folder, open_url, size, version, modified_at, opened_at)
       select $1, $2, f.id, f.name, f.home, f.place, coalesce(f.folder, ''), f.open, f.size, f.version, f.modified, case when $4 then now() end
         from jsonb_to_recordset($3::jsonb) as f(id text, name text, home text, place text, folder text, open text, size bigint, version text, modified timestamptz)
       on conflict (user_id, file_id) do update set name = excluded.name, home = excluded.home, place = excluded.place, folder = excluded.folder, open_url = coalesce(excluded.open_url, person_files.open_url),
         size = excluded.size, version = excluded.version, modified_at = excluded.modified_at, opened_at = coalesce(excluded.opened_at, person_files.opened_at), read_at = now()`,
    [p.orgId, p.userId, JSON.stringify([...new Map(files.map((f) => [f.id, f])).values()]), opened],
  );
}
