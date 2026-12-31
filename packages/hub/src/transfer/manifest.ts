/**
 * The identity manifest of a workspace export (VAN-3045): every thing in
 * the workspace with its id, its kind, where it is now, and every place it
 * held before. A place is written against what travels with it (the
 * workspace, a thing in the export, a registry or a kind by prefix), so an
 * import into another hub puts each old address back on the same id.
 */
import type { Db } from '../db/db.ts';
import { addressesOf, type Thing, type ThingKind } from '../identity/things.ts';
import { HUB_DIR, type KeptLine } from './rows.ts';

export const MANIFEST_PATH = `${HUB_DIR}/identity.json`;

/** A thing's home, as an import can find it again. */
export type HomeRef =
  | { readonly at: 'org' }
  | { readonly at: 'workspace' }
  | { readonly at: 'thing'; readonly id: string }
  | { readonly at: 'registry'; readonly prefix: string }
  | { readonly at: 'kind'; readonly prefix: string }
  /** Another workspace of the hub it left: the same id where it lands, else one with the same slug. */
  | { readonly at: 'other-workspace'; readonly id: string; readonly slug: string };

export interface Place {
  readonly kind: ThingKind;
  readonly home: HomeRef;
  readonly name: string;
}

export interface ManifestThing extends Place {
  readonly id: string;
  /** A view's file, when it shows a page. */
  readonly path: string | null;
  /** Its address when it was exported, for a person reading the file. */
  readonly address: string | null;
  /** Every place it held before, oldest first. */
  readonly aliases: readonly Place[];
}

export interface Manifest {
  readonly version: 1;
  readonly workspace: { readonly id: string; readonly slug: string };
  readonly things: readonly ManifestThing[];
}

const PARTS: ReadonlySet<ThingKind> = new Set(['view', 'box', 'claim', 'page', 'section']);

export async function buildManifest(db: Db, orgId: string, workspace: { readonly id: string; readonly slug: string }): Promise<Manifest> {
  const things = await db.query<Thing>("select id, org_id, kind, home_id, name, path, workspace_id, created_at, deleted_at from things where org_id = $1 and workspace_id = $2 and deleted_at is null and kind <> 'bundle' order by kind, created_at, id", [orgId, workspace.id]);
  const ids = new Set(things.map((t) => t.id));
  const aliases = await db.query<{ thing_id: string; kind: ThingKind; home_id: string; name: string }>('select thing_id, kind, home_id, name from thing_aliases where thing_id = any($1::text[]) order by created_at, home_id, name', [[...ids]]);
  const registries = new Map((await db.query<{ id: string; prefix: string }>('select id, prefix from decision_registries where org_id = $1', [orgId])).map((r) => [r.id, r.prefix]));
  // An item's home is the series it numbers in, named by the code that home was given under.
  const kinds = new Map((await db.query<{ id: string; prefix: string }>('select home_id as id, code as prefix from key_codes where org_id = $1 order by retired_at nulls last', [orgId])).map((r) => [r.id, r.prefix]));
  const workspaces = new Map((await db.query<{ id: string; slug: string }>('select id, slug from workspaces where org_id = $1', [orgId])).map((r) => [r.id, r.slug]));
  const homeRef = (homeId: string): HomeRef => {
    if (homeId === orgId) return { at: 'org' };
    if (homeId === workspace.id) return { at: 'workspace' };
    if (registries.has(homeId)) return { at: 'registry', prefix: registries.get(homeId)! };
    if (kinds.has(homeId)) return { at: 'kind', prefix: kinds.get(homeId)! };
    if (workspaces.has(homeId)) return { at: 'other-workspace', id: homeId, slug: workspaces.get(homeId)! };
    return { at: 'thing', id: homeId };
  };
  const addresses = await addressesOf(db, orgId, things);
  return {
    version: 1,
    workspace,
    things: things.map((t) => ({
      id: t.id,
      kind: t.kind,
      home: homeRef(t.home_id),
      name: t.name,
      path: t.path,
      address: addresses.get(t.id) ?? null,
      aliases: aliases.filter((a) => a.thing_id === t.id).map((a) => ({ kind: a.kind, home: homeRef(a.home_id), name: a.name })),
    })),
  };
}

/** The id a document had in the export, by the slug its folder is named for. */
export function exportedDocumentId(m: Manifest, slug: string): string | undefined {
  return m.things.find((t) => t.kind === 'document' && t.home.at === 'workspace' && t.name === slug)?.id;
}

/**
 * Puts a document's parts in place before its first save in this hub, as
 * parts that are gone: the save names its parts, and each one it names
 * takes back the id it had (syncParts). One the save does not name stays
 * gone. Answers the ids it placed, so a refused save can take them out.
 */
export async function seedParts(db: Db, orgId: string, workspaceId: string, m: Manifest, documentId: string): Promise<string[]> {
  const inDoc = m.things.filter((t) => PARTS.has(t.kind) && t.home.at === 'thing' && t.home.id === documentId);
  const homes = new Set(inDoc.map((t) => t.id));
  const sections = m.things.filter((t) => t.kind === 'section' && t.home.at === 'thing' && homes.has(t.home.id));
  const seeds = [...inDoc, ...sections].map((t) => ({ id: t.id, kind: t.kind, home: (t.home as { id: string }).id, name: t.name, path: t.path }));
  if (!seeds.length) return [];
  const placed = await db.query<{ id: string }>(
    `insert into things (id, org_id, kind, home_id, name, path, workspace_id, deleted_at)
       select s.id, $1, s.kind, s.home, s.name, s.path, $2, now() from jsonb_to_recordset($3::jsonb) as s(id text, kind text, home text, name text, path text)
       on conflict (id) do nothing returning id`,
    [orgId, workspaceId, JSON.stringify(seeds)],
  );
  return placed.map((p) => p.id);
}

/** Takes out parts placed for a save that was refused. */
export async function unseedParts(db: Db, ids: readonly string[]): Promise<void> {
  if (ids.length) await db.query('delete from things where id = any($1::text[]) and deleted_at is not null', [[...ids]]);
}

/**
 * Puts every old place back as an alias of the thing that held it, for
 * each thing the import kept or found already here. A place another thing
 * holds as its alias here stays that thing's.
 */
export async function restoreAliases(db: Db, orgId: string, workspaceId: string, m: Manifest): Promise<KeptLine[]> {
  const lines: KeptLine[] = [];
  const home = async (ref: HomeRef): Promise<string | undefined> => {
    switch (ref.at) {
      case 'org':
        return orgId;
      case 'workspace':
        return workspaceId;
      case 'thing':
        return ref.id === m.workspace.id ? workspaceId : (await db.query<{ id: string }>('select id from things where id = $1 and org_id = $2', [ref.id, orgId]))[0]?.id;
      case 'registry':
        return (await db.query<{ id: string }>('select id from decision_registries where org_id = $1 and prefix = $2', [orgId, ref.prefix]))[0]?.id;
      case 'kind':
        return (await db.query<{ id: string }>('select home_id as id from key_codes where org_id = $1 and code = $2', [orgId, ref.prefix]))[0]?.id;
      case 'other-workspace':
        return (await db.query<{ id: string }>('select id from workspaces where org_id = $1 and (id = $2 or slug = $3) order by (id = $2) desc limit 1', [orgId, ref.id, ref.slug]))[0]?.id;
    }
  };
  for (const t of m.things) {
    if (!t.aliases.length) continue;
    const id = t.kind === 'workspace' ? workspaceId : t.id;
    const here = (await db.query<{ id: string }>('select id from things where id = $1 and org_id = $2 and kind = $3 and workspace_id = $4', [id, orgId, t.kind, workspaceId]))[0];
    const name = t.address ?? t.id;
    if (!here) {
      lines.push({ kind: 'alias', name, status: 'refused', why: `${t.aliases.length} old addresses: the ${t.kind} did not come in with its id` });
      continue;
    }
    for (const a of t.aliases) {
      const homeId = await home(a.home);
      const what = `${name} was ${a.home.at === 'registry' || a.home.at === 'kind' ? `${a.home.prefix}-` : ''}${a.name}`;
      if (!homeId) {
        lines.push({ kind: 'alias', name: what, status: 'refused', why: `its old home (${a.home.at}) is not in this hub` });
        continue;
      }
      const holder = (await db.query<{ thing_id: string }>('select thing_id from thing_aliases where org_id = $1 and kind = $2 and home_id = $3 and name = $4', [orgId, a.kind, homeId, a.name]))[0]?.thing_id;
      if (holder !== undefined) {
        lines.push(holder === id ? { kind: 'alias', name: what, status: 'exists' } : { kind: 'alias', name: what, status: 'refused', why: 'another thing here held that address first' });
        continue;
      }
      await db.query('insert into thing_aliases (org_id, kind, home_id, name, thing_id) values ($1, $2, $3, $4, $5)', [orgId, a.kind, homeId, a.name, id]);
      lines.push({ kind: 'alias', name: what, status: 'kept' });
    }
  }
  return lines;
}
