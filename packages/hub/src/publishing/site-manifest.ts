/**
 * A public site's manifests (VAN-3089): what each send was built from and
 * what it sent. The recipe names each document as drawn by the hash of
 * its drawing in the blob store, with the key of the inputs it was drawn
 * from, so the next send redraws only what changed, and back rebuilds an
 * earlier send exactly. The viewer and the engine are kept by hash too.
 */
import { createHash } from 'node:crypto';
import type { SiteTelemetry } from '@vantage/publish';
import type { SiteWorkspace } from '@vantage/export';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';

export type SiteAct = 'publish' | 'pull' | 'dark' | 'back';

/** One document as a send carried it. */
export interface ManifestDoc {
  readonly documentId: string;
  readonly workspaceId: string;
  readonly workspace: string;
  readonly slug: string;
  readonly title: string;
  readonly description?: string | undefined;
  readonly folder: readonly string[];
  readonly versionId: string;
  /** Pages a steward pulled, cut from this drawing. */
  readonly cut: readonly string[];
  /** The hash of everything it was drawn from: the same key draws the same page. */
  readonly key: string;
  /** The drawing, by its hash in the blob store. */
  readonly drawn: string;
}

/** What a site is built from, whole: building it again gives the same files. */
export interface SiteRecipe {
  readonly name: string;
  readonly description?: string | undefined;
  readonly url: string;
  readonly telemetry?: SiteTelemetry | undefined;
  readonly workspaces: readonly SiteWorkspace[];
  /** The viewer and the engine, by hash in the blob store. */
  readonly viewer: string;
  readonly engine: string;
  readonly documents: readonly ManifestDoc[];
}

export interface ManifestFile {
  readonly path: string;
  readonly hash: string;
  readonly size: number;
}

export interface ManifestRow {
  readonly id: string;
  readonly org_id: string;
  readonly publication_id: string;
  readonly act: SiteAct;
  /** None for a dark send. */
  readonly recipe: SiteRecipe | null;
  readonly files: readonly ManifestFile[];
  readonly from_manifest: string | null;
  readonly who: string;
  readonly created_at: Date;
}

export const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

const siteKey = (orgId: string, hash: string): string => `sites/${orgId}/${hash}`;

/** Keeps text in the blob store by its hash, once, and answers the hash. */
export async function keepText(ctx: AppContext, orgId: string, text: string, contentType: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const hash = sha256(bytes);
  if ((await ctx.blob.size(siteKey(orgId, hash))) === undefined) await ctx.blob.put(siteKey(orgId, hash), bytes, contentType);
  return hash;
}

/** Text kept by keepText; undefined when the store no longer holds it. */
export async function keptText(ctx: AppContext, orgId: string, hash: string): Promise<string | undefined> {
  const bytes = await ctx.blob.get(siteKey(orgId, hash));
  return bytes ? new TextDecoder().decode(bytes) : undefined;
}

export async function saveManifest(db: Db, m: { readonly orgId: string; readonly publicationId: string; readonly act: SiteAct; readonly recipe: SiteRecipe | null; readonly files: readonly { readonly path: string; readonly bytes: Uint8Array }[]; readonly from: string | null; readonly who: string }): Promise<string> {
  const id = randomId();
  const files: ManifestFile[] = m.files.map((f) => ({ path: f.path, hash: sha256(f.bytes), size: f.bytes.byteLength }));
  await db.query('insert into site_manifests (id, org_id, publication_id, act, recipe, files, from_manifest, who) values ($1, $2, $3, $4, $5, $6, $7, $8)', [id, m.orgId, m.publicationId, m.act, m.recipe ? JSON.stringify(m.recipe) : null, JSON.stringify(files), m.from, m.who]);
  return id;
}

/** A site's sends, newest first. */
export async function manifestsOf(db: Db, publicationId: string, limit = 20): Promise<ManifestRow[]> {
  return db.query<ManifestRow>('select * from site_manifests where publication_id = $1 order by created_at desc, id limit $2', [publicationId, limit]);
}

export async function manifestById(db: Db, publicationId: string, id: string): Promise<ManifestRow | undefined> {
  return (await db.query<ManifestRow>('select * from site_manifests where publication_id = $1 and id = $2', [publicationId, id]))[0];
}

/** The newest send that is not dark: what the public reads, or read before the site went dark. */
export async function lastLit(db: Db, publicationId: string): Promise<ManifestRow | undefined> {
  return (await db.query<ManifestRow>("select * from site_manifests where publication_id = $1 and act <> 'dark' order by created_at desc, id limit 1", [publicationId]))[0];
}
