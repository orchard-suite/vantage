/** Rows and reads for documents, versions, and artifacts. Writes live in save.ts. */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { byId, byIds, once } from '../load/loader.ts';
import type { BindDetail, ImportMap } from './model.ts';
import type { DocumentForm } from './form.ts';
import type { Attachment } from './assets.ts';
import { accessView, documentShown, type Reader } from '../access/narrowing.ts';

export interface DocumentRow {
  readonly id: string;
  readonly org_id: string;
  readonly workspace_id: string;
  readonly name: string;
  readonly slug: string;
  /** The folder it sits in (VAN-3110); null at the top of its workspace. */
  readonly folder_id: string | null;
  /** Its place among its siblings (VAN-3046); null sorts after, by name. */
  readonly place: number | null;
  readonly head_version_id: string | null;
  /** Source slugs the head version binds to. */
  readonly bind_sources: readonly string[];
  /** The person who made it; null for a source, or when they are gone. */
  readonly created_by: string | null;
  /** What it holds (VAN-3041); null until a save or a draw reads it. */
  readonly form: DocumentForm | null;
  /** How much it holds in its form's word (picture views, pages, slides); null until a save or a draw reads it. */
  readonly parts: number | null;
  /** Kept and no longer in use (VAN-3046): out of its space's main list. */
  readonly archived: boolean;
  /** Written for agents: out of its space's main list. */
  readonly for_agents: boolean;
  /** The document that took its place, by id. */
  readonly replaced_by_id: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface VersionRow {
  readonly id: string;
  readonly org_id: string;
  readonly document_id: string;
  readonly hash: string;
  readonly yaml: string;
  readonly imports: ImportMap;
  readonly pins: Record<string, unknown>;
  readonly attachments: readonly Attachment[];
  readonly author_user_id: string | null;
  /** Whose work the version is (VAN-3185): the author, or for housekeeping the credit it carried. Every byline reads it. */
  readonly credit_user_id: string | null;
  readonly surface: string;
  readonly message: string;
  readonly parent_id: string | null;
  /** Layout score per view id, filled in when the version renders. */
  readonly scores: Readonly<Record<string, number>>;
  readonly created_at: Date;
}

export type VersionSummary = Omit<VersionRow, 'yaml' | 'imports' | 'pins' | 'attachments'>;

/** Drawn with every render: the viewer bundle's shell and each view's entry in it. */
export type RenderedKind = 'bundle' | 'view';
/** Made from a render the first time someone asks: a view's SVG and PNG, and the standalone HTML. */
export type DerivedKind = 'svg' | 'png' | 'html';
export type ArtifactKind = RenderedKind | DerivedKind;

export interface ArtifactRow {
  readonly id: string;
  readonly org_id: string;
  readonly version_hash: string;
  readonly view_id: string;
  readonly kind: ArtifactKind;
  readonly blob_key: string;
  readonly bytes: number;
  readonly content_type: string;
  /** The render that wrote it; null on files from before renders had ids. */
  readonly render_id: string | null;
  /** A view entry's digest; null on every other kind. */
  readonly digest: string | null;
  readonly created_at: Date;
}

const DOC = 'select id, org_id, workspace_id, name, slug, folder_id, place, head_version_id, bind_sources, created_by, form, parts, archived, for_agents, replaced_by_id, created_at, updated_at from documents';
const VER_SUMMARY = 'select id, org_id, document_id, hash, author_user_id, credit_user_id, surface, message, parent_id, scores, created_at from versions';

/** A workspace's documents; with a reader, only those not restricted away from them (VAN-2012). */
export async function listDocuments(db: Db, workspaceId: string, reader?: Reader): Promise<DocumentRow[]> {
  if (!reader) return db.query<DocumentRow>(`${DOC} where workspace_id = $1 order by place nulls last, name`, [workspaceId]);
  return db.query<DocumentRow>(`${DOC} d ${accessView('array[$1]', '$2', '$3', '$4')} where workspace_id = $1 and ${documentShown('d')} order by place nulls last, name`, [workspaceId, reader.userId, [...reader.teamIds], reader.bundle ?? null]);
}

/** A workspace's document by its slug, asked once a request. */
export async function documentBySlug(db: Db, workspaceId: string, slug: string): Promise<DocumentRow | undefined> {
  const d = await once(`document:slug\n${workspaceId}\n${slug}`, ['documents'], () => maybe<DocumentRow>(db, `${DOC} where workspace_id = $1 and slug = $2`, [workspaceId, slug]));
  return d && { ...d };
}

/** The documents these slugs name in a workspace, by slug, in one statement. */
export async function documentsBySlug(db: Db, workspaceId: string, slugs: readonly string[]): Promise<Map<string, DocumentRow>> {
  if (!slugs.length) return new Map();
  return new Map((await db.query<DocumentRow>(`${DOC} where workspace_id = $1 and slug = any($2::text[])`, [workspaceId, slugs])).map((d) => [d.slug, d]));
}

/** Versions by id, in one statement, each read once a request. */
export async function versionsById(db: Db, ids: readonly string[]): Promise<Map<string, VersionRow>> {
  if (!ids.length) return new Map();
  return byIds('version', ids, ['versions'], (some) => readVersions(db, some));
}

async function readVersions(db: Db, ids: readonly string[]): Promise<Map<string, VersionRow>> {
  return new Map((await db.query<VersionRow>('select * from versions where id = any($1::text[])', [[...ids]])).map((v) => [v.id, v]));
}

export async function documentById(db: Db, id: string): Promise<DocumentRow | undefined> {
  return maybe<DocumentRow>(db, `${DOC} where id = $1`, [id]);
}

/** Documents in the org whose head version binds to the source. */
/** Documents of a workspace whose head version reads a connector slug: only a connector's own workspace reads it. */
/** A document a source run may redraw, with what it reads of its sources. */
export interface BoundDocument {
  readonly id: string;
  /** Null until it is saved or its binds are worked out again: it redraws on any change. */
  readonly bind_detail: BindDetail | null;
}

/** Every document of a workspace that draws from this source. */
export async function documentsBoundTo(db: Db, workspaceId: string, sourceSlug: string): Promise<BoundDocument[]> {
  return db.query<BoundDocument>('select id, bind_detail from documents where workspace_id = $1 and bind_sources @> $2::jsonb order by name', [workspaceId, JSON.stringify([sourceSlug])]);
}

/** Every document of a workspace that binds a box to anything: where open items of any connector may land. */
export async function documentsBindingAny(db: Db, workspaceId: string): Promise<BoundDocument[]> {
  return db.query<BoundDocument>('select id, bind_detail from documents where workspace_id = $1 and jsonb_array_length(bind_sources) > 0 order by name', [workspaceId]);
}

export async function versionById(db: Db, id: string): Promise<VersionRow | undefined> {
  // A version is read once a request; the ids asked in one turn go in one statement.
  return byId('version', id, ['versions'], (ids) => readVersions(db, ids));
}

export async function headVersion(db: Db, doc: DocumentRow): Promise<VersionRow | undefined> {
  return doc.head_version_id ? versionById(db, doc.head_version_id) : undefined;
}

/** Every document of a workspace that has a head, with that head version: two statements, however many documents. */
export async function documentsWithHeads(db: Db, workspaceId: string): Promise<{ readonly doc: DocumentRow; readonly head: VersionRow }[]> {
  const docs = await listDocuments(db, workspaceId);
  const ids = docs.flatMap((d) => (d.head_version_id ? [d.head_version_id] : []));
  const heads = new Map((ids.length ? await db.query<VersionRow>('select * from versions where id = any($1::text[])', [ids]) : []).map((v) => [v.id, v]));
  return docs.flatMap((doc) => {
    const head = doc.head_version_id ? heads.get(doc.head_version_id) : undefined;
    return head ? [{ doc, head }] : [];
  });
}

/** A document's versions, newest first; `range` keeps those made between two instants, and `skip` pages on. */
export async function listVersions(db: Db, documentId: string, limit = 50, range: { readonly after: Date | null; readonly before: Date | null } = { after: null, before: null }, skip = 0): Promise<VersionSummary[]> {
  return db.query<VersionSummary>(`${VER_SUMMARY} where document_id = $1 and ($3::timestamptz is null or created_at >= $3) and ($4::timestamptz is null or created_at < $4) order by created_at desc limit $2 offset $5`, [documentId, limit, range.after, range.before, skip]);
}

export async function artifactsFor(db: Db, hash: string): Promise<ArtifactRow[]> {
  return db.query<ArtifactRow>('select * from artifacts where version_hash = $1 order by view_id, kind', [hash]);
}

export async function artifact(db: Db, hash: string, viewId: string, kind: ArtifactKind): Promise<ArtifactRow | undefined> {
  return maybe<ArtifactRow>(db, 'select * from artifacts where version_hash = $1 and view_id = $2 and kind = $3', [hash, viewId, kind]);
}
