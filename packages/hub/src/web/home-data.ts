/**
 * What the home page shows, in as few queries as it can: every document the
 * reader may open with its head version's view count, last author, whether
 * the worker has drawn it yet, whether it has a picture for a thumbnail,
 * and how far it drifted from its sources; the reader's own name; and
 * which view a card shows.
 */
import { whoOf, type Who } from '../auth/address.ts';
import { once } from '../load/loader.ts';
import { people } from '../shared/facts.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { versionById, type ArtifactRow } from '../documents/repo.ts';
import { documentForm, type DocumentForm } from '../documents/form.ts';
import { loadStored } from '../documents/model.ts';
import { IN_USE } from '../pages/aside.ts';
import { ACCESS_TABLES, accessView, documentShown } from '../access/narrowing.ts';

export interface HomeDocument {
  readonly id: string;
  readonly workspaceId: string;
  /** The folder it sits in inside its workspace, if any. */
  readonly folderId: string | null;
  /** The reader starred it. */
  readonly starred: boolean;
  readonly slug: string;
  readonly name: string;
  readonly updatedAt: Date;
  /** Views on the head version, from its layout scores; 0 until the worker has drawn it. */
  readonly views: number;
  readonly author: string | null;
  /** The worker has written the head version's bundle. */
  readonly rendered: boolean;
  /** A view picture exists for the thumbnail route. */
  readonly hasThumb: boolean;
  /** Source slugs the head version binds to. */
  readonly sources: readonly string[];
  /** Boxes on the head version that no longer match what its sources found: missing, undeclared, or changed. */
  readonly drift: number;
  /** The person who made it, for the workspace's delete rule. */
  readonly createdBy: string | null;
  /** That person's name: the document's owner in the Library. */
  readonly owner: string | null;
  /** What it holds, which decides its section in the workspace (VAN-3041). */
  readonly form: DocumentForm;
  /** How much, in its form's word: picture views, pages, or slides; null until it is saved or drawn again. */
  readonly parts: number | null;
  /** Out of its space's main list, and why (VAN-3046). */
  readonly aside?: 'archived' | 'agents';
}

interface Row {
  id: string;
  folder_id: string | null;
  starred: boolean;
  workspace_id: string;
  created_by: string | null;
  slug: string;
  name: string;
  updated_at: Date;
  bind_sources: string[] | null;
  scores: Record<string, number> | null;
  author: string | null;
  owner: string | null;
  rendered: boolean;
  has_thumb: boolean;
  drift: { missing?: number; undeclared?: number; mismatched?: number } | null;
  form: DocumentForm | null;
  parts: number | null;
  head_version_id: string | null;
  archived: boolean;
  for_agents: boolean;
}

/** The tables the documents a reader sees are read from, beside the access rules' own (VAN-2012). */
const DOCUMENT_TABLES = ['versions', 'users', 'artifacts', 'drift_reports', 'stars'];

/** The documents a reader sees across their workspaces: one restricted away from them is left out (VAN-2012). */
export async function homeDocuments(db: Db, workspaces: readonly AccessibleWorkspace[], reader: Pick<Principal, 'userId' | 'teamIds'> = { userId: '', teamIds: [] }, limit = 500): Promise<HomeDocument[]> {
  const key = `documents\n${reader.userId}\n${[...reader.teamIds].sort().join(',')}\n${limit}\n${workspaces.map((w) => w.id).sort().join(',')}`;
  return [...(await once(key, [...ACCESS_TABLES, ...DOCUMENT_TABLES], () => readDocuments(db, workspaces, reader, limit)))];
}

async function readDocuments(db: Db, workspaces: readonly AccessibleWorkspace[], reader: Pick<Principal, 'userId' | 'teamIds'>, limit: number): Promise<HomeDocument[]> {
  const ids = workspaces.map((w) => w.id);
  const userId = reader.userId;
  if (!ids.length) return [];
  const rows = await db.query<Row>(
    `select d.id, d.folder_id, exists (select 1 from stars s where s.document_id = d.id and s.user_id = $3) as starred, d.workspace_id, d.created_by, d.slug, d.name, d.updated_at, d.bind_sources, d.form, d.parts, d.head_version_id, d.archived, d.for_agents, v.scores,
            coalesce(u.display_name, u.subject) as author,
            coalesce(o.display_name, o.subject) as owner,
            exists (select 1 from artifacts a where a.version_hash = v.hash and a.kind = 'bundle') as rendered,
            exists (select 1 from artifacts a where a.version_hash = v.hash and a.kind in ('view', 'svg') and a.view_id <> '') as has_thumb,
            dr.counts as drift
       from documents d
       left join versions v on v.id = d.head_version_id
       left join users u on u.id = v.credit_user_id
       left join users o on o.id = d.created_by
       left join drift_reports dr on dr.document_id = d.id and dr.version_id = d.head_version_id
       ${accessView('$1', '$3', '$4')}
      where d.workspace_id = any($1::text[]) and ${documentShown('d')}
      order by d.updated_at desc, d.name
      limit $2`,
    [ids, limit, userId, [...reader.teamIds]],
  );
  const forms = await formsOf(db, rows);
  return rows.map((r) => ({
    id: r.id,
    form: forms.get(r.id) ?? 'diagram',
    parts: r.parts,
    ...(r.archived ? { aside: 'archived' as const } : r.for_agents ? { aside: 'agents' as const } : {}),
    folderId: r.folder_id,
    starred: Boolean(r.starred),
    workspaceId: r.workspace_id,
    createdBy: r.created_by,
    slug: r.slug,
    name: r.name,
    updatedAt: r.updated_at,
    views: r.scores ? Object.keys(r.scores).length : 0,
    author: r.author,
    owner: r.owner,
    rendered: Boolean(r.rendered),
    hasThumb: Boolean(r.has_thumb),
    sources: r.bind_sources ?? [],
    drift: r.drift ? (r.drift.missing ?? 0) + (r.drift.undeclared ?? 0) + (r.drift.mismatched ?? 0) : 0,
  }));
}

/** How many documents a reader sees in one space: those its Docs list shows, every one, and the ones they starred. */
export interface SpaceCount {
  readonly docs: number;
  readonly all: number;
  readonly starred: number;
}

/**
 * How many documents a reader sees in each of their spaces, counted by the
 * database (VAN-2012's rules applied as the list applies them). A kind's
 * definition is setup, never one of a space's documents (VAN-3068), so
 * `docs` leaves kinds out, and what is archived or for agents (VAN-3046); a document whose form is not kept yet is read
 * from its head.
 */
export async function homeCounts(db: Db, workspaces: readonly AccessibleWorkspace[], reader: Pick<Principal, 'userId' | 'teamIds'>): Promise<Map<string, SpaceCount>> {
  const ids = workspaces.map((w) => w.id);
  if (!ids.length) return new Map();
  const key = `document counts\n${reader.userId}\n${[...reader.teamIds].sort().join(',')}\n${[...ids].sort().join(',')}`;
  return once(key, [...ACCESS_TABLES, 'stars', 'versions'], async () => {
    const rows = await db.query<{ workspace_id: string; form: DocumentForm | null; n: number; used: number; starred: number; heads: (string | null)[] | null }>(
      `select d.workspace_id, d.form, count(*)::int as n, count(*) filter (where ${IN_USE})::int as used,
              count(*) filter (where exists (select 1 from stars s where s.document_id = d.id and s.user_id = $2))::int as starred,
              case when d.form is null then array_agg(d.head_version_id) filter (where ${IN_USE}) end as heads
         from documents d ${accessView('$1', '$2', '$3')}
        where d.workspace_id = any($1::text[]) and ${documentShown('d')}
        group by d.workspace_id, d.form`,
      [ids, reader.userId, [...reader.teamIds]],
    );
    const out = new Map<string, SpaceCount>();
    for (const r of rows) {
      let kinds = r.form === 'kind' ? r.used : 0;
      for (const head of r.heads ?? []) if ((await headForm(db, head)) === 'kind') kinds++;
      const was = out.get(r.workspace_id) ?? { docs: 0, all: 0, starred: 0 };
      out.set(r.workspace_id, { docs: was.docs + r.used - kinds, all: was.all + r.n, starred: was.starred + r.starred });
    }
    return out;
  });
}

/** The form a head version holds, or none when there is no head. */
async function headForm(db: Db, headVersionId: string | null): Promise<DocumentForm | undefined> {
  const head = headVersionId ? await versionById(db, headVersionId) : undefined;
  if (!head) return undefined;
  const loaded = loadStored(head.yaml, head.imports);
  return documentForm(loaded.model, loaded.document);
}

/** Each document's form; one the worker has not yet drawn since forms were kept is read from its head. */
async function formsOf(db: Db, rows: readonly Row[]): Promise<Map<string, DocumentForm>> {
  const out = new Map<string, DocumentForm>();
  for (const r of rows) {
    if (r.form) {
      out.set(r.id, r.form);
      continue;
    }
    const form = await headForm(db, r.head_version_id);
    if (form) out.set(r.id, form);
  }
  return out;
}

/** The reader as the hub knows them: their display name (else the subject the identity provider sent), their email unless it is the name already, and who a face draws. */
export async function readerIdentity(db: Db, p: Principal): Promise<{ name: string; email?: string; who: Who }> {
  const u = (await people(db, p.orgId)).byId.get(p.userId);
  const email = u?.email?.trim();
  const name = u?.displayName?.trim() || p.subject;
  return { name, ...(email && email !== name ? { email } : {}), who: whoOf(email, name) };
}

/** Under this a view picture is all but empty: a frame and no boxes. */
export const THUMB_FLOOR_BYTES = 4000;

/**
 * The pictures a card may show, best first: the simplest view that still
 * has something in it. A card is small, so the view with the least to draw
 * reads best there, and it is usually the overview; a view under the
 * floor comes after every other.
 */
export async function thumbnailArtifacts(db: Db, hash: string): Promise<ArtifactRow[]> {
  return db.query<ArtifactRow>(
    `select * from artifacts where version_hash = $1 and kind in ('view', 'svg') and view_id <> ''
      order by (bytes < $2), bytes, view_id`,
    [hash, THUMB_FLOOR_BYTES],
  );
}
